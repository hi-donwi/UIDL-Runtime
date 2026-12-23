use serde_json::{Map, Value};

use crate::scope::child;

/// A theme as `conformance/themes/` holds them: primitives, semantics and widget variants.
#[derive(Debug, Clone)]
pub struct Theme {
    value: Value,
}

impl Theme {
    /// A theme read from its JSON.
    pub fn new(value: Value) -> Self {
        Self { value }
    }

    /// The value of a token, such as `primitives.border.width-thin`. The parts of a name may be
    /// joined with dots as well: `primitives.border.width.thin` is the same token.
    pub fn resolve_token(&self, path: &str) -> Option<&Value> {
        let mut parts = path.splitn(3, '.');
        let layer = parts.next()?;
        let category = parts.next()?;
        let known = match layer {
            "primitives" => PRIMITIVES.contains(&category),
            "semantics" => {
                matches!(
                    category,
                    "color" | "spacing" | "radius" | "shadow" | "typography"
                )
            }
            _ => false,
        };
        if !known {
            return None;
        }
        let name = parts.next().unwrap_or_default().replace('.', "-");
        child(child(child(&self.value, layer)?, category)?, &name)
    }

    /// The variant `name` of a widget type: the props and the style that a node which names it
    /// in `themeRef` starts from.
    pub(crate) fn variant(&self, widget: &str, name: &str) -> Option<&Map<String, Value>> {
        let variants = child(child(&self.value, "variants")?, &widget.to_lowercase())?;
        variants
            .as_array()?
            .iter()
            .find(|variant| child(variant, "name").and_then(Value::as_str) == Some(name))?
            .as_object()
    }
}

/// The categories of primitive tokens. Each token of them has a CSS variable.
const PRIMITIVES: [&str; 6] = ["color", "spacing", "radius", "shadow", "font", "border"];

/// The CSS variable of a token reference: `{primitives.color.primary}` is
/// `var(--color-primary)`. Only a primitive token has one.
pub fn token_ref_to_css_var(reference: &str) -> Option<String> {
    let path = reference.strip_prefix('{')?.strip_suffix('}')?;
    let (category, name) = path.strip_prefix("primitives.")?.split_once('.')?;
    PRIMITIVES
        .contains(&category)
        .then(|| format!("var(--{category}-{})", name.replace('.', "-")))
}
