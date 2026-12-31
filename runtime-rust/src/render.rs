use std::borrow::Cow;
use std::collections::BTreeSet;
use std::sync::Arc;

use serde_json::{Map, Value};

use crate::document::{Document, MAX_NODE_DEPTH};
use crate::error::{Error, ErrorCode};
use crate::expr::{evaluate, is_met};
use crate::json::truthy;
use crate::params::{event_actions, param_path, Arguments, TooLarge, MAX_COPIED_VALUES};
use crate::scope::Scope;
use crate::theme::Theme;

/// The widget types a host is handed without registering them: the table in `docs/conformance-matrix.md`.
pub const WIDGET_TYPES: [&str; 38] = [
    "Container",
    "Row",
    "Column",
    "Stack",
    "Spacer",
    "Divider",
    "Text",
    "Icon",
    "Image",
    "Button",
    "Badge",
    "DescriptionList",
    "TextField",
    "Checkbox",
    "Switch",
    "Slider",
    "Select",
    "Textarea",
    "RadioGroup",
    "Form",
    "ListView",
    "GridView",
    "DataTable",
    "PageBar",
    "Chart",
    "KanbanBoard",
    "TreeView",
    "Sidebar",
    "Navbar",
    "Toolbar",
    "Drawer",
    "Panel",
    "Popover",
    "Dialog",
    "Snackbar",
    "QRCode",
    "Barcode",
    "DataMatrix",
];

/// How many nodes one pass renders, unless the host sets another limit. Definitions that use
/// each other and repeated nodes can make a small document very large.
pub const DEFAULT_MAX_NODES: usize = 100_000;

/// What a document shows now.
#[derive(Debug, Clone)]
pub struct Rendered<'a> {
    /// The root. It is empty when the root is hidden, and holds one node for each item when
    /// the root is repeated.
    pub nodes: Vec<RenderedNode<'a>>,
    /// The nodes that were left out, and why.
    pub failures: Vec<RenderFailure>,
}

impl<'a> Rendered<'a> {
    /// The first node with this id, looked for from the root down.
    pub fn find(&self, id: &str) -> Option<&RenderedNode<'a>> {
        self.nodes.iter().find_map(|node| node.find(id))
    }
}

/// A node that a pass left out.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RenderFailure {
    /// The id of the node.
    pub node_id: String,
    /// `UNSUPPORTED_COMPONENT` for a type or a definition nobody has, `DOCUMENT_VALIDATION`
    /// for a definition that contains itself.
    pub code: ErrorCode,
    /// Why it was left out, for a person.
    pub message: String,
}

/// One node, ready for a widget: its bindings are resolved, its definition is expanded and
/// what is hidden is gone. It borrows from the document and the state.
#[derive(Debug, Clone)]
#[non_exhaustive]
pub struct RenderedNode<'a> {
    /// The id, unique for each use of a definition.
    pub id: Cow<'a, str>,
    /// The widget type, such as `Text`. `custom` and `slot` ask for a widget of the host.
    pub kind: &'a str,
    /// The widget of the host that a `custom` or `slot` node asks for, when it names one.
    pub custom: Option<&'a str>,
    /// The props with a value. A binding to a missing value gives no prop.
    pub props: Vec<(&'a str, Cow<'a, Value>)>,
    /// The style of the theme variant and of the node. A token reference is left as it is.
    pub style: Vec<(&'a str, Cow<'a, Value>)>,
    /// The actions of each event. Give them to [`Runtime::run`](crate::Runtime::run).
    pub events: Vec<(&'a str, Cow<'a, Value>)>,
    /// The names of the screen sizes the node is shown on. `None` is all of them.
    pub breakpoints: Option<&'a Value>,
    /// The name tests find the node by.
    pub test_id: Option<&'a str>,
    /// The nodes inside.
    pub children: Vec<RenderedNode<'a>>,
    /// The nodes inside each named slot, in the order of the document.
    pub slots: Vec<(&'a str, Vec<RenderedNode<'a>>)>,
}

impl<'a> RenderedNode<'a> {
    /// The prop `name`.
    pub fn prop(&self, name: &str) -> Option<&Value> {
        entry(&self.props, name).map(AsRef::as_ref)
    }

    /// The style field `name`.
    pub fn style(&self, name: &str) -> Option<&Value> {
        entry(&self.style, name).map(AsRef::as_ref)
    }

    /// The actions of the event `name`.
    pub fn event(&self, name: &str) -> Option<&Value> {
        entry(&self.events, name).map(AsRef::as_ref)
    }

    fn find(&self, id: &str) -> Option<&Self> {
        if self.id == id {
            return Some(self);
        }
        let slots = self.slots.iter().flat_map(|(_, nodes)| nodes);
        self.children
            .iter()
            .chain(slots)
            .find_map(|node| node.find(id))
    }

    /// The node as JSON, for a client in another process. What is empty is left out.
    pub fn to_value(&self) -> Value {
        fn object<'v>(entries: impl Iterator<Item = (&'v str, Value)>) -> Value {
            entries
                .map(|(key, value)| (key.to_owned(), value))
                .collect()
        }
        let nodes = |nodes: &[Self]| nodes.iter().map(Self::to_value).collect::<Value>();
        let resolved = |entries: &[(&'a str, Cow<'a, Value>)]| {
            object(entries.iter().map(|(key, value)| (*key, (**value).clone())))
        };

        let mut fields = Map::new();
        fields.insert("id".into(), self.id.as_ref().into());
        fields.insert("type".into(), self.kind.into());
        if let Some(custom) = self.custom {
            fields.insert("custom".into(), custom.into());
        }
        let slots = self
            .slots
            .iter()
            .map(|(name, inside)| (*name, nodes(inside)));
        for (key, is_empty, value) in [
            ("props", self.props.is_empty(), resolved(&self.props)),
            ("style", self.style.is_empty(), resolved(&self.style)),
            ("events", self.events.is_empty(), resolved(&self.events)),
            ("children", self.children.is_empty(), nodes(&self.children)),
            ("slots", self.slots.is_empty(), object(slots)),
        ] {
            if !is_empty {
                fields.insert(key.into(), value);
            }
        }
        if let Some(breakpoints) = self.breakpoints {
            fields.insert("breakpoints".into(), breakpoints.clone());
        }
        if let Some(test_id) = self.test_id {
            fields.insert("testId".into(), test_id.into());
        }
        Value::Object(fields)
    }
}

fn entry<'e, T>(entries: &'e [(&str, T)], name: &str) -> Option<&'e T> {
    let mut entries = entries.iter();
    entries
        .find(|(key, _)| *key == name)
        .map(|(_, value)| value)
}

/// What one pass reads.
pub(crate) struct Pass<'a> {
    pub(crate) document: &'a Document,
    pub(crate) theme: Option<&'a Theme>,
    pub(crate) host_widgets: &'a BTreeSet<String>,
    pub(crate) max_nodes: usize,
}

impl<'a> Pass<'a> {
    pub(crate) fn render(self, scope: &Scope<'a>) -> Result<Rendered<'a>, Error> {
        let mut renderer = Renderer {
            pass: self,
            visited: 0,
            left: MAX_COPIED_VALUES,
            failures: Vec::new(),
        };
        let mut nodes = Vec::new();
        if let Some(fields) = renderer.pass.document.root() {
            let root = Layer {
                fields,
                prefix: None,
                arguments: None,
                patches: Vec::new(),
            };
            let place = Place {
                depth: 1,
                expanding: None,
            };
            renderer.node(root, scope, place, &mut nodes)?;
        }
        Ok(Rendered {
            nodes,
            failures: renderer.failures,
        })
    }
}

/// A node as the document holds it. Inside a definition, `prefix` is the id of the instance and
/// `arguments` is what it gave.
#[derive(Clone)]
struct Layer<'a> {
    fields: &'a Map<String, Value>,
    prefix: Option<Arc<str>>,
    arguments: Option<Arc<Arguments<'a>>>,
    /// What the variants of the definition change on the node, the last one on top.
    patches: Vec<&'a Map<String, Value>>,
}

impl<'a> Layer<'a> {
    /// A node with these `fields`, written in the same place as this one.
    fn beside(&self, fields: &'a Map<String, Value>) -> Self {
        Self::written(fields, self.prefix.clone(), self.arguments.clone())
    }

    fn written(
        fields: &'a Map<String, Value>,
        prefix: Option<Arc<str>>,
        arguments: Option<Arc<Arguments<'a>>>,
    ) -> Self {
        let id = fields.get("id").and_then(Value::as_str).unwrap_or_default();
        let patches = arguments.as_ref().map(|it| it.patches(id));
        Self {
            fields,
            prefix,
            patches: patches.unwrap_or_default(),
            arguments,
        }
    }

    /// What a value of this node reads.
    fn scope<'s>(&self, scope: &'s Scope<'a>) -> Cow<'s, Scope<'a>> {
        match &self.arguments {
            Some(arguments) => Cow::Owned(scope.clone().with_arguments(arguments.clone())),
            None => Cow::Borrowed(scope),
        }
    }

    fn field(&self, key: &str) -> Option<&'a Value> {
        // The other fields a variant changes are merged key by key (`Layer::objects`).
        let is_replaced = matches!(key, "visibility" | "themeRef");
        let mut patches = self.patches.iter().rev().filter(|_| is_replaced);
        patches
            .find_map(|patch| patch.get(key))
            .or_else(|| self.fields.get(key))
    }

    /// The object `key` of the node and of each patch, the last one on top.
    fn objects(&self, key: &str) -> impl DoubleEndedIterator<Item = &'a Map<String, Value>> + '_ {
        let key = key.to_owned();
        std::iter::once(&self.fields)
            .chain(&self.patches)
            .filter_map(move |fields| fields.get(&key)?.as_object())
    }

    /// The field `name` of the object `key`, unless it reads a parameter that holds nothing.
    /// Then it is as if it was not written.
    fn entry(&self, key: &str, name: &str) -> Option<&'a Value> {
        let value = self.objects(key).rev().find_map(|fields| fields.get(name));
        value.filter(|value| self.gives(key, value))
    }

    fn gives(&self, key: &str, value: &Value) -> bool {
        let (Some(arguments), Some(path)) = (&self.arguments, param_path(value)) else {
            return true;
        };
        match key {
            "props" => arguments.value(path).is_some(),
            "events" => arguments.has_actions(path),
            _ => true,
        }
    }

    /// The fields of the object `key`, as [`Layer::entry`] gives them.
    fn entries(&self, key: &str) -> Vec<(&'a str, &'a Value)> {
        let objects: Vec<_> = self.objects(key).collect();
        let mut entries = Vec::new();
        for (level, fields) in objects.iter().enumerate() {
            let above = &objects[level + 1..];
            let on_top = fields
                .iter()
                .filter(|(name, _)| !above.iter().any(|fields| fields.contains_key(*name)))
                .filter(|(_, value)| self.gives(key, value));
            entries.extend(on_top.map(|(name, value)| (name.as_str(), value)));
        }
        entries
    }

    fn text(&self, key: &str) -> Option<&'a str> {
        self.fields.get(key)?.as_str()
    }

    fn object(&self, key: &str) -> Option<&'a Map<String, Value>> {
        self.fields.get(key)?.as_object()
    }

    fn id(&self) -> Cow<'a, str> {
        let id = self.text("id").unwrap_or_default();
        match &self.prefix {
            Some(prefix) => Cow::Owned(format!("{prefix}__{id}")),
            None => Cow::Borrowed(id),
        }
    }
}

/// Where a node is in the tree.
#[derive(Clone, Copy)]
struct Place<'p> {
    depth: usize,
    expanding: Option<&'p Expanding<'p>>,
}

/// A definition that is being expanded, and the ones it is inside of.
struct Expanding<'p> {
    name: &'p str,
    outer: Option<&'p Expanding<'p>>,
}

/// A node with the definition it is an instance of, whose fields stand behind its own.
struct Node<'a> {
    kind: &'a str,
    own: Layer<'a>,
    base: Option<Layer<'a>>,
}

impl<'a> Node<'a> {
    /// The layer that holds `key`: the node, or else its definition.
    fn layer(&self, key: &str) -> Option<&Layer<'a>> {
        let base = self.base.as_ref();
        std::iter::once(&self.own)
            .chain(base)
            .find(|layer| layer.field(key).is_some())
    }

    fn field(&self, key: &str) -> Option<&'a Value> {
        self.layer(key)?.field(key)
    }

    /// The object `key` of the definition and of the node.
    fn objects(&self, key: &str) -> [Option<&'a Map<String, Value>>; 2] {
        [
            self.base.as_ref().and_then(|base| base.object(key)),
            self.own.object(key),
        ]
    }

    /// The widget of the host a `custom` node asks for.
    fn custom(&self) -> Option<&'a str> {
        let name = |value: Cow<'a, Value>| match value {
            Cow::Borrowed(value) => value.as_str(),
            Cow::Owned(_) => None,
        };
        let prop = |key: &str| {
            let layers = std::iter::once(&self.own).chain(&self.base);
            let (layer, value) = layers
                .filter_map(|layer| Some((layer, layer.entry("props", key)?)))
                .next()?;
            match (&layer.arguments, param_path(value)) {
                (Some(arguments), Some(path)) => name(arguments.written(path)?),
                _ => value.as_str(),
            }
        };
        let named = [prop("component"), prop("name")];
        let of_node = self.field("name").and_then(Value::as_str);
        let named = named.into_iter().chain([of_node]).flatten();
        let reference = self.base.as_ref().unwrap_or(&self.own).text("ref");
        named.chain(reference).find(|name| !name.is_empty())
    }

    fn is_visible(&self, scope: &Scope<'a>) -> bool {
        // As in the reference runtime, only a condition that counts as true is evaluated.
        let Some(layer) = self.layer("visibility") else {
            return true;
        };
        match layer.field("visibility").and_then(|it| it.get("condition")) {
            Some(condition) if truthy(Some(condition)) => is_met(condition, &layer.scope(scope)),
            _ => true,
        }
    }
}

/// One item of a repeated node.
#[derive(Clone, Copy)]
struct Item<'a> {
    name: &'a str,
    value: &'a Value,
}

struct Renderer<'a> {
    pass: Pass<'a>,
    visited: usize,
    /// How many values of actions may be copied yet.
    left: usize,
    failures: Vec<RenderFailure>,
}

impl<'a> Renderer<'a> {
    fn visit(&mut self, depth: usize) -> Result<(), Error> {
        self.visited += 1;
        let message = if depth > MAX_NODE_DEPTH {
            format!("The rendered nodes are nested deeper than {MAX_NODE_DEPTH} levels.")
        } else if self.visited > self.pass.max_nodes {
            let limit = self.pass.max_nodes;
            format!("The document renders more than {limit} nodes, the limit of the host.")
        } else {
            return Ok(());
        };
        Err(Error::new(ErrorCode::Render, message))
    }

    fn leave_out(&mut self, id: Cow<'a, str>, code: ErrorCode, message: String) {
        self.failures.push(RenderFailure {
            node_id: id.into_owned(),
            code,
            message,
        });
    }

    /// The definition `fields` as the instance `own` gets it, with the arguments it gives here.
    fn definition(
        &mut self,
        fields: &'a Map<String, Value>,
        own: &Layer<'a>,
        prefix: Arc<str>,
        scope: &Scope<'a>,
    ) -> Result<Layer<'a>, Error> {
        let written = |name: &str| own.entry("args", name);
        let outer = own.arguments.as_ref();
        let scope = own.scope(scope);
        let arguments = Arguments::of_instance(fields, written, outer, &scope, &mut self.left)
            .map_err(too_large)?;
        Ok(Layer::written(fields, Some(prefix), arguments))
    }

    /// Renders the node `own` into `out`: one node, none when it is hidden, or one for each item.
    fn node(
        &mut self,
        own: Layer<'a>,
        scope: &Scope<'a>,
        place: Place<'_>,
        out: &mut Vec<RenderedNode<'a>>,
    ) -> Result<(), Error> {
        self.visit(place.depth)?;
        let id = own.id();

        let component = own.text("componentId").filter(|name| !name.is_empty());
        let mut base = None;
        if let Some(name) = component {
            if contains_itself(name, place.expanding) {
                let message = format!("The definition \"{name}\" contains itself.");
                self.leave_out(id, ErrorCode::DocumentValidation, message);
                return Ok(());
            }
            let Some(fields) = self.pass.document.definition(name) else {
                let message = format!("The document has no definition \"{name}\".");
                self.leave_out(id, ErrorCode::UnsupportedComponent, message);
                return Ok(());
            };
            base = Some(self.definition(fields, &own, Arc::from(id.as_ref()), scope)?);
        }
        let expanding = component.map(|name| Expanding {
            name,
            outer: place.expanding,
        });

        let kind = base
            .as_ref()
            .unwrap_or(&own)
            .text("type")
            .unwrap_or_default();
        let is_custom = matches!(kind, "custom" | "slot");
        if !is_custom && !WIDGET_TYPES.contains(&kind) && !self.pass.host_widgets.contains(kind) {
            let message = format!("No widget of type \"{kind}\" is known.");
            self.leave_out(id, ErrorCode::UnsupportedComponent, message);
            return Ok(());
        }

        let mut node = Node { kind, own, base };
        if !node.is_visible(scope) {
            return Ok(());
        }
        let inside = [
            // What an instance adds to a definition is not part of the definition, so it may
            // use the definition again: a card may be put inside a card.
            Place {
                depth: place.depth + 1,
                expanding: place.expanding,
            },
            Place {
                depth: place.depth + 1,
                expanding: expanding.as_ref().or(place.expanding),
            },
        ];

        let repeat = node.layer("repeat").filter(|_| !is_custom);
        let Some((name, items)) = repeat.and_then(|layer| repeated(layer, scope)) else {
            out.push(self.shown(&node, id, None, scope, inside)?);
            return Ok(());
        };
        // An instance that repeats gives arguments for each item, which can read the row.
        let instance = node
            .base
            .as_ref()
            .filter(|base| base.arguments.is_some() && node.own.fields.contains_key("repeat"));
        let instance = instance.map(|base| (base.fields, base.prefix.clone().unwrap_or_default()));
        for (index, value) in items.iter().enumerate() {
            if index > 0 {
                self.visit(place.depth)?;
            }
            let scope = scope.with_item(name, value, index);
            if let Some((fields, prefix)) = &instance {
                let base = self.definition(fields, &node.own, prefix.clone(), &scope)?;
                node.base = Some(base);
            }
            if node.is_visible(&scope) {
                let id = Cow::Owned(format!("{id}-repeat-{index}"));
                let item = Some(Item { name, value });
                out.push(self.shown(&node, id, item, &scope, inside)?);
            }
        }
        Ok(())
    }

    /// The node itself, with everything inside it. `inside` is where the content of the node
    /// and where the content of its definition is.
    fn shown(
        &mut self,
        node: &Node<'a>,
        id: Cow<'a, str>,
        item: Option<Item<'a>>,
        scope: &Scope<'a>,
        inside: [Place<'_>; 2],
    ) -> Result<RenderedNode<'a>, Error> {
        let variant = self.pass.theme.and_then(|theme| {
            let name = node.field("themeRef")?.as_str()?;
            theme.variant(node.kind, name)
        });
        let of_variant = |key: &str| variant.and_then(|variant| variant.get(key)?.as_object());
        let place_of = |layer: &Layer<'a>| inside[usize::from(!std::ptr::eq(layer, &node.own))];

        let mut children = Vec::new();
        if let Some(layer) = node.layer("children") {
            self.nodes(
                layer,
                layer.fields.get("children"),
                scope,
                place_of(layer),
                &mut children,
            )?;
        }
        let mut slots = Vec::new();
        for (layer, name) in slot_layers(node) {
            let content = layer.object("slots").and_then(|slots| slots.get(name));
            let mut nodes = Vec::new();
            self.nodes(layer, content, scope, place_of(layer), &mut nodes)?;
            slots.push((name, nodes));
        }

        Ok(RenderedNode {
            id,
            kind: node.kind,
            custom: matches!(node.kind, "custom" | "slot")
                .then(|| node.custom())
                .flatten(),
            props: props(node, of_variant("props"), item, scope),
            style: style(node, of_variant("style")),
            events: self.events(node)?,
            breakpoints: node
                .field("visibility")
                .and_then(|it| it.get("breakpoints")),
            test_id: node.field("testId").and_then(Value::as_str),
            children,
            slots,
        })
    }

    fn events(&mut self, node: &Node<'a>) -> Result<Vec<(&'a str, Cow<'a, Value>)>, Error> {
        let mut events = Vec::new();
        for (layer, name, actions) in merged(node, "events", None) {
            let arguments = layer.and_then(|layer| layer.arguments.as_ref());
            let actions = event_actions(actions, arguments, &mut self.left).map_err(too_large)?;
            events.extend(actions.map(|actions| (name, actions)));
        }
        Ok(events)
    }

    fn nodes(
        &mut self,
        layer: &Layer<'a>,
        nodes: Option<&'a Value>,
        scope: &Scope<'a>,
        place: Place<'_>,
        out: &mut Vec<RenderedNode<'a>>,
    ) -> Result<(), Error> {
        let nodes = nodes.and_then(Value::as_array).into_iter().flatten();
        for fields in nodes.filter_map(Value::as_object) {
            self.node(layer.beside(fields), scope, place, out)?;
        }
        Ok(())
    }
}

fn too_large(_: TooLarge) -> Error {
    let message = "The actions that instances give to their components are too large.";
    Error::new(ErrorCode::Render, message)
}

fn contains_itself(name: &str, mut expanding: Option<&Expanding<'_>>) -> bool {
    while let Some(definition) = expanding {
        if definition.name == name {
            return true;
        }
        expanding = definition.outer;
    }
    false
}

/// The items a `repeat` goes through and the name of one, or `None` when it names no rows.
fn repeated<'a>(layer: &Layer<'a>, scope: &Scope<'a>) -> Option<(&'a str, &'a Vec<Value>)> {
    let repeat = layer.field("repeat")?;
    let mut source = repeat.get("dataSource")?;
    if let (Some(arguments), Some(path)) = (&layer.arguments, param_path(source)) {
        // A list and a text are never owned: an expression gives only those it has read.
        let Cow::Borrowed(value) = arguments.value(path)? else {
            return None;
        };
        source = value;
    }
    let items = match source {
        Value::String(name) => scope.source(name)?,
        inline => inline,
    };
    let name = repeat.get("itemName").and_then(Value::as_str);
    Some((name.unwrap_or("item"), items.as_array()?))
}

/// The fields of the object `key` of the theme variant, the definition and the node, which lie on
/// top of each other, each with the layer it was written in. A theme variant has none.
fn merged<'n, 'a>(
    node: &'n Node<'a>,
    key: &str,
    of_variant: Option<&'a Map<String, Value>>,
) -> Vec<(Option<&'n Layer<'a>>, &'a str, &'a Value)> {
    let is_in = |layer: &Layer<'a>, name: &str| layer.entry(key, name).is_some();
    let is_in_base = |name: &str| node.base.as_ref().is_some_and(|base| is_in(base, name));

    let of_variant = of_variant.into_iter().flatten();
    let mut fields: Vec<_> = of_variant
        .filter(|(name, _)| !is_in_base(name) && !is_in(&node.own, name))
        .map(|(name, value)| (None, name.as_str(), value))
        .collect();
    if let Some(base) = &node.base {
        let of_base = base.entries(key).into_iter();
        let shown = of_base.filter(|(name, _)| !is_in(&node.own, name));
        fields.extend(shown.map(|(name, value)| (Some(base), name, value)));
    }
    let of_own = node.own.entries(key).into_iter();
    fields.extend(of_own.map(|(name, value)| (Some(&node.own), name, value)));
    fields
}

/// Each slot with the layer that fills it: the node, or else its definition.
fn slot_layers<'n, 'a>(node: &'n Node<'a>) -> Vec<(&'n Layer<'a>, &'a str)> {
    let [of_base, of_own] = node.objects("slots");
    let is_own = |name: &String| of_own.is_some_and(|slots| slots.contains_key(name));
    let mut slots = Vec::new();
    if let (Some(base), Some(names)) = (&node.base, of_base) {
        for name in names.keys() {
            let layer = if is_own(name) { &node.own } else { base };
            slots.push((layer, name.as_str()));
        }
    }
    let is_new = |name: &&String| !of_base.is_some_and(|slots| slots.contains_key(*name));
    let added = of_own.into_iter().flat_map(Map::keys).filter(is_new);
    slots.extend(added.map(|name| (&node.own, name.as_str())));
    slots
}

/// Names no document may give a widget: markup, and what a renderer keeps for itself.
fn is_refused_prop(name: &str) -> bool {
    matches!(
        name,
        "dangerouslySetInnerHTML" | "ref" | "key" | "__proto__"
    )
}

fn props<'a>(
    node: &Node<'a>,
    of_variant: Option<&'a Map<String, Value>>,
    item: Option<Item<'a>>,
    scope: &Scope<'a>,
) -> Vec<(&'a str, Cow<'a, Value>)> {
    let base_scope = node.base.as_ref().map(|base| base.scope(scope));
    let own_scope = node.own.scope(scope);
    let scope_of = |layer: Option<&Layer<'a>>| match (layer, &base_scope) {
        (None, _) => scope,
        (Some(layer), Some(base_scope)) if !std::ptr::eq(layer, &node.own) => base_scope,
        _ => &own_scope,
    };
    let mut props: Vec<_> = merged(node, "props", of_variant)
        .into_iter()
        .filter(|(_, name, _)| !is_refused_prop(name) && item.is_none_or(|item| item.name != *name))
        .filter_map(|(layer, name, value)| Some((name, resolve(value, scope_of(layer))?)))
        .collect();
    // An item is data. What looks like a binding in it is not resolved.
    if let Some(item) = item.filter(|item| !is_refused_prop(item.name)) {
        props.push((item.name, Cow::Borrowed(item.value)));
    }

    // A widget that names a data source receives its rows.
    if entry(&props, "rows").is_none() {
        let source = entry(&props, "dataSource").and_then(|source| source.as_str());
        let rows = source.and_then(|name| scope.source(name));
        if let Some(rows) = rows.filter(|rows| rows.is_array()) {
            props.push(("rows", Cow::Borrowed(rows)));
        }
    }
    props
}

/// The value of a prop: what a `$bind` or an `$expr` gives, or else the value itself.
fn resolve<'a>(value: &'a Value, scope: &Scope<'a>) -> Option<Cow<'a, Value>> {
    if let Value::Object(fields) = value {
        if let Some(path) = fields.get("$bind") {
            return scope.resolve(path.as_str()?);
        }
        if let Some(expr) = fields.get("$expr") {
            return evaluate(expr, scope);
        }
    }
    Some(Cow::Borrowed(value))
}

/// The style of the variant with the style of the node on top. The deprecated `responsive`
/// field is read into the values it changes, as `{"base": ..., "md": ...}`.
fn style<'a>(
    node: &Node<'a>,
    of_variant: Option<&'a Map<String, Value>>,
) -> Vec<(&'a str, Cow<'a, Value>)> {
    let responsive = node.field("responsive").and_then(Value::as_object);
    let sizes_of = |key: &str| responsive.and_then(|fields| fields.get(key)?.as_object());

    let mut style: Vec<_> = merged(node, "style", of_variant)
        .into_iter()
        .filter(|(_, key, _)| sizes_of(key).is_none())
        .map(|(_, key, value)| (key, Cow::Borrowed(value)))
        .collect();
    for key in responsive.into_iter().flat_map(Map::keys) {
        let Some(sizes) = sizes_of(key) else {
            continue;
        };
        let of_base = || node.base.as_ref()?.entry("style", key);
        let mut value = match node.own.entry("style", key).or_else(of_base) {
            Some(Value::Object(sizes)) => sizes.clone(),
            Some(base) => Map::from_iter([("base".to_owned(), base.clone())]),
            None => Map::new(),
        };
        value.extend(sizes.clone());
        style.push((key.as_str(), Cow::Owned(Value::Object(value))));
    }
    style
}
