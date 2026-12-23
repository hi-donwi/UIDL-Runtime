import { findRefusedStatePaths, isStateWritingActionKind } from "../actions/statePaths";
import { checkExpression } from "../expr/checkExpression";
import { DEFAULT_WIDGET_TYPES } from "../registry/defaultWidgetTypes";
import { refusedPropReason, type PropOrigin, type PropReceiver } from "../renderer/documentProps";
import { DEFAULT_MAX_RENDERED_NODE_COUNT, countRenderedNodes } from "../renderer/renderedNodes";
import { RENDER_SCOPE_PREFIXES, isBindPath } from "../state/bindings";
import { findPrototypeKey } from "../state/createDocumentState";
import { ActionSchema } from "../schemas/actions";
import { hasOwn } from "../utils/hasOwn";
import { checkNested } from "./nesting";
import type { UIDLDocument, UIDLNode } from "../types";

export interface SemanticIssue {
  code:
    | "DUPLICATE_NODE_ID"
    | "EMPTY_NODE_ID"
    | "TREE_DEPTH_EXCEEDED"
    | "NODE_COUNT_EXCEEDED"
    | "UNDECLARED_DATASOURCE"
    | "INVALID_BINDING_SCOPE"
    | "MALFORMED_BINDING"
    | "MALFORMED_EXPRESSION"
    | "INVALID_STATE_PATH"
    | "RESERVED_PATH_SEGMENT"
    | "HELD_BACK_PROP"
    | "UNKNOWN_ACTION_TYPE"
    | "INVALID_ACTION"
    | "UNKNOWN_COMPONENT_TYPE";
  message: string;
  path?: string;
  nodeId?: string;
}

export interface SemanticValidationOptions {
  /** How many nodes may be inside one another. 32 unless it is set. */
  maxDepth?: number;
  /**
   * How many nodes a document may have. 500 unless it is set, a bound for documents from outside
   * the host. A compiled form has about four nodes for each field, so a host that compiles forms
   * of more than 120 fields sets a higher one for them.
   */
  maxNodeCount?: number;
  /**
   * How many nodes a document may render, with its definitions expanded and its repeated nodes
   * counted once per item of a list the document holds. 100,000 unless it is set, as for a renderer
   * (`RenderOptions.maxRenderedNodeCount`).
   */
  maxRenderedNodeCount?: number;
  /**
   * The catalog a strict check reads in place of the types of the default registry. A type is
   * known when the set holds it as it is written, or holds its name in lower case without
   * punctuation (`DataTable` as `datatable`).
   */
  knownComponents?: ReadonlySet<string>;
  /** Reports a node whose type the catalog does not hold. Off unless it is set. */
  strictComponents?: boolean;
  /**
   * Types of the runtime's own widgets for which the host has registered a widget of its own.
   * Their props are held to the rule for a host's widget, as the renderer holds them.
   */
  hostWidgetTypes?: ReadonlySet<string>;
}

export interface SemanticValidationResult {
  valid: boolean;
  issues: SemanticIssue[];
  /** How many nodes the document holds, its definitions included. */
  nodeCount: number;
  maxDepth: number;
}

const DEFAULT_MAX_DEPTH = 32;
const DEFAULT_MAX_NODE_COUNT = 500;

/** A node of these types is rendered by a component of the host, whatever the registry holds for the type. */
const HOST_RENDERED_TYPES = new Set(["custom", "slot"]);

/** The types that the default registry renders with a widget of the runtime. */
const BUILT_IN_WIDGET_TYPES = new Set(DEFAULT_WIDGET_TYPES.filter((type) => !HOST_RENDERED_TYPES.has(type)));

/** The types the renderer finds a component for when the host has added none to the registry. */
const DEFAULT_KNOWN_TYPES = new Set([...DEFAULT_WIDGET_TYPES, ...HOST_RENDERED_TYPES]);

const ACTION_SCOPE_PREFIXES = [...RENDER_SCOPE_PREFIXES, "event"];

/** What is wrong with `__proto__`, `constructor` and `prototype` as a segment of a path. */
const ADDRESSES_A_PROTOTYPE = "which addresses an object's prototype, not a value in the model";

/** The keys under which an action holds the actions that follow it, by the kind of the action. */
const FOLLOW_UP_ACTIONS = new Map<string, readonly string[]>([
  ["if", ["then", "else"]],
  ["mutate", ["onSuccess", "onError"]],
  ["command", ["onSuccess", "onError"]],
  ["download", ["onSuccess", "onError"]],
  ["query", ["onSuccess", "onError"]],
]);

/** Where a value stands in a document. */
interface Place {
  /** The node that holds the value. */
  nodeId: string;
  /** An action reads the value, so a `$bind` in it may name the event that started the action. */
  inAction: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A prop that holds a `$bind` or a `$expr` gets its value when the node is rendered. */
function propOriginOf(value: unknown): PropOrigin {
  const isResolved = typeof value === "object" && value !== null && (hasOwn(value, "$bind") || hasOwn(value, "$expr"));
  return isResolved ? "resolved" : "literal";
}

/** A component name in lower case without punctuation: `DataTable` and `data-table` become `datatable`. */
function normalizeComponentName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, "");
}

/** The default types by their normalized name, to tell an author which spelling the registry holds. */
const DEFAULT_TYPE_BY_NORMALIZED_NAME = new Map([...DEFAULT_KNOWN_TYPES].map((type) => [normalizeComponentName(type), type]));

/**
 * Validates a UIDLDocument for semantic integrity, structural safety, and bounds limits.
 * Fail-closed: returns valid=false if any rule violation is detected.
 */
export function validateUidlSemantic(
  doc: UIDLDocument,
  options?: SemanticValidationOptions
): SemanticValidationResult {
  const issues: SemanticIssue[] = [];
  const maxAllowedDepth = options?.maxDepth ?? DEFAULT_MAX_DEPTH;
  const maxAllowedNodes = options?.maxNodeCount ?? DEFAULT_MAX_NODE_COUNT;
  const maxRenderedNodes = options?.maxRenderedNodeCount ?? DEFAULT_MAX_RENDERED_NODE_COUNT;
  const strictComponents = options?.strictComponents ?? false;
  const knownComponents = options?.knownComponents;
  const hostWidgetTypes = options?.hostWidgetTypes;

  const definitions: Record<string, unknown> = isRecord(doc.definitions) ? doc.definitions : {};
  const definitionRoots = new Set<unknown>(Object.values(definitions));

  const declaredDataSources = new Set<string>(
    doc.dataSources ? Object.keys(doc.dataSources) : []
  );

  // The name of a data source is a segment of `data.<name>` and of `state.$data.<name>`.
  for (const name of declaredDataSources) {
    const segment = findPrototypeKey(name);
    if (segment !== undefined) {
      issues.push({
        code: "RESERVED_PATH_SEGMENT",
        message: `Data source "${name}" names "${segment}", ${ADDRESSES_A_PROTOTYPE}. It is not fetched, not subscribed to and not exposed.`,
        path: `dataSources.${name}`,
      });
    }
  }

  const seenNodeIds = new Set<string>();
  let totalNodeCount = 0;
  let observedMaxDepth = 0;

  function reportScope(bindingPath: string, issuePath: string, place: Place, scopes: readonly string[]) {
    issues.push({
      code: "INVALID_BINDING_SCOPE",
      message: `Binding path "${bindingPath}" must start with a valid scope (${scopes.join(", ")})`,
      path: issuePath,
      nodeId: place.nodeId,
    });
  }

  /** No path resolves `__proto__`, `constructor` or `prototype` (ADR-0013): the binding reads `undefined`. */
  function reportReservedSegment(bindingPath: string, segment: string, issuePath: string, place: Place) {
    issues.push({
      code: "RESERVED_PATH_SEGMENT",
      message: `Binding path "${bindingPath}" names "${segment}", ${ADDRESSES_A_PROTOTYPE}. It resolves to undefined.`,
      path: issuePath,
      nodeId: place.nodeId,
    });
  }

  function checkBindTarget(bindTarget: unknown, bindPath: string, place: Place) {
    if (typeof bindTarget !== "string" || bindTarget.trim() === "") {
      issues.push({
        code: "MALFORMED_BINDING",
        message: `$bind value must be a non-empty string, received: ${JSON.stringify(bindTarget)}`,
        path: bindPath,
        nodeId: place.nodeId,
      });
      return;
    }

    const trimmed = bindTarget.trim();
    const hasValidActionPrefix = place.inAction && /^(event)(\..+)?$/.test(trimmed);
    if (!isBindPath(trimmed) && !hasValidActionPrefix) {
      reportScope(trimmed, bindPath, place, place.inAction ? ACTION_SCOPE_PREFIXES : RENDER_SCOPE_PREFIXES);
      return;
    }

    const segment = findPrototypeKey(trimmed);
    if (segment !== undefined) reportReservedSegment(trimmed, segment, bindPath, place);
  }

  /** Checks the `$bind` that `record` itself holds, then hands each of its other entries to `visit`. */
  function walkEntries(
    record: Record<string, unknown>,
    recordPath: string,
    place: Place,
    visit: (key: string, entry: unknown, entryPath: string) => void,
  ) {
    if (hasOwn(record, "$bind")) checkBindTarget(record.$bind, recordPath, place);

    for (const [key, entry] of Object.entries(record)) {
      if (key !== "$bind") visit(key, entry, `${recordPath}.${key}`);
    }
  }

  /**
   * Checks every `$bind` and every `$expr` in `value`, however deep they are.
   *
   * `insideExpression` is set below an expression that `checkExpressionAt` has read. There a
   * `$expr` is one more operand of that expression, and the value of a `literal` is data.
   */
  function checkBindings(value: unknown, currentPath: string, place: Place, insideExpression = false) {
    if (!value || typeof value !== "object") return;

    if (Array.isArray(value)) {
      for (let i = 0; i < value.length; i++) {
        checkBindings(value[i], `${currentPath}[${i}]`, place, insideExpression);
      }
      return;
    }

    const record = value as Record<string, unknown>;
    if (insideExpression && hasOwn(record, "literal")) return;

    walkEntries(record, currentPath, place, (key, entry, entryPath) => {
      if (key === "$expr" && !insideExpression) checkExpressionAt(entry, entryPath, place);
      else checkBindings(entry, entryPath, place, insideExpression);
    });
  }

  /**
   * Checks an expression: that the grammar defines it, and the bindings in it.
   *
   * The evaluator resolves what it does not know to `undefined`, so without this report a
   * condition that is written the wrong way is never met and nobody is told.
   */
  function checkExpressionAt(expr: unknown, exprPath: string, place: Place) {
    for (const problem of checkExpression(expr)) {
      const issuePath = `${exprPath}${problem.at}`;
      if (problem.kind === "scope") {
        // A `path` is resolved against the render scope, in an action too.
        reportScope(problem.bindingPath, issuePath, place, RENDER_SCOPE_PREFIXES);
      } else if (problem.kind === "reserved") {
        reportReservedSegment(problem.bindingPath, problem.segment, issuePath, place);
      } else {
        issues.push({ code: "MALFORMED_EXPRESSION", message: problem.message, path: issuePath, nodeId: place.nodeId });
      }
    }

    checkBindings(expr, exprPath, place, true);
  }

  /**
   * Checks an action and the actions it leads to: the steps of a `sequence`, the branches of an
   * `if`, and what follows a `mutate`, `command`, `download` or `query`. Reports the state paths
   * it names that a document may not write.
   */
  function checkAction(action: unknown, actionPath: string, place: Place) {
    if (!isRecord(action)) {
      checkBindings(action, actionPath, place);
      return;
    }

    walkEntries(action, actionPath, place, (kind, config, configPath) => {
      if (isStateWritingActionKind(kind) && isRecord(config)) {
        // What `ActionInterpreter` refuses with `INVALID_STATE` when the action runs.
        for (const refused of findRefusedStatePaths(kind, config)) {
          issues.push({
            code: "INVALID_STATE_PATH",
            message: refused.reason,
            path: `${configPath}.${refused.field}`,
            nodeId: place.nodeId,
          });
        }
      }

      const followUps = FOLLOW_UP_ACTIONS.get(kind);

      if (kind === "sequence" && Array.isArray(config)) {
        config.forEach((step, index) => checkAction(step, `${configPath}[${index}]`, place));
      } else if (followUps && isRecord(config)) {
        walkEntries(config, configPath, place, (key, entry, entryPath) => {
          if (followUps.includes(key)) checkAction(entry, entryPath, place);
          else if (kind === "if" && key === "condition") checkExpressionAt(entry, entryPath, place);
          else checkBindings(entry, entryPath, place);
        });
      } else {
        checkBindings(config, configPath, place);
      }
    });
  }

  /**
   * The type a node is rendered as. An instance of a definition is rendered as the root of that
   * definition, whatever type the instance names. The root itself is rendered as its own type:
   * the renderer does not follow a `componentId` that it carries.
   */
  function renderedTypeOf(node: UIDLNode): unknown {
    if (!node.componentId || definitionRoots.has(node)) return node.type;

    const definition = hasOwn(definitions, node.componentId) ? definitions[node.componentId] : undefined;
    return isRecord(definition) ? definition.type : undefined;
  }

  /**
   * The widget that receives the props of `node`, as far as the rule for props has to know it.
   * A type the document does not settle counts as a widget of the host, which receives the most.
   */
  function propReceiverOf(node: UIDLNode): PropReceiver {
    const type = renderedTypeOf(node);
    if (typeof type !== "string" || !BUILT_IN_WIDGET_TYPES.has(type) || hostWidgetTypes?.has(type)) return "host";
    return type === "Form" ? "builtInForm" : "builtIn";
  }

  /**
   * Checks the props of a node: whether the renderer passes each of them on to the widget
   * (ADR-0014), and the bindings and expressions in them. The row actions of a table hold a
   * condition without a `$expr` around it.
   */
  function checkProps(node: UIDLNode, propsPath: string, place: Place) {
    if (!isRecord(node.props)) {
      checkBindings(node.props, propsPath, place);
      return;
    }

    const receiver = propReceiverOf(node);

    walkEntries(node.props, propsPath, place, (name, value, valuePath) => {
      // Reported when the prop is held back whatever it resolves to. Where the resolved value
      // decides, the document does not hold it, and the renderer reports when it renders.
      const reason = refusedPropReason(name, value, propOriginOf(value), receiver);
      if (reason !== undefined) {
        issues.push({
          code: "HELD_BACK_PROP",
          message: `Prop "${name}" is not passed on, because ${reason}.`,
          path: valuePath,
          nodeId: place.nodeId,
        });
      }

      if (node.type === "DataTable" && name === "rowActions" && Array.isArray(value)) {
        value.forEach((rowAction, index) => checkRowAction(rowAction, `${valuePath}[${index}]`, place));
      } else {
        checkBindings(value, valuePath, place);
      }
    });
  }

  function checkRowAction(rowAction: unknown, rowActionPath: string, place: Place) {
    if (!isRecord(rowAction)) {
      checkBindings(rowAction, rowActionPath, place);
      return;
    }

    walkEntries(rowAction, rowActionPath, place, (key, entry, entryPath) => {
      if (key === "visibleWhen") checkExpressionAt(entry, entryPath, place);
      else checkBindings(entry, entryPath, place);
    });
  }

  function validateAction(action: unknown, actionPath: string, nodeId: string) {
    if (!action || typeof action !== "object") {
      issues.push({
        code: "INVALID_ACTION",
        message: `Action at ${actionPath} must be an object`,
        path: actionPath,
        nodeId,
      });
      return;
    }

    const parsed = ActionSchema.safeParse(action);
    if (!parsed.success) {
      issues.push({
        code: "UNKNOWN_ACTION_TYPE",
        message: `Invalid or unknown action at ${actionPath}: ${parsed.error.issues.map((i) => i.message).join("; ")}`,
        path: actionPath,
        nodeId,
      });
    }

    checkAction(action, actionPath, { nodeId, inAction: true });
  }

  function checkEvents(events: Record<string, unknown>, basePath: string, nodeId: string) {
    for (const [eventName, eventPayload] of Object.entries(events)) {
      const eventPath = `${basePath}.${eventName}`;
      if (Array.isArray(eventPayload)) {
        for (let i = 0; i < eventPayload.length; i++) {
          validateAction(eventPayload[i], `${eventPath}[${i}]`, nodeId);
        }
      } else if (eventPayload && typeof eventPayload === "object") {
        validateAction(eventPayload, eventPath, nodeId);
      }
    }
  }

  function walkNode(node: UIDLNode, currentDepth: number, nodePath: string) {
    totalNodeCount++;
    if (currentDepth > observedMaxDepth) {
      observedMaxDepth = currentDepth;
    }

    if (currentDepth > maxAllowedDepth) {
      issues.push({
        code: "TREE_DEPTH_EXCEEDED",
        message: `Tree depth of ${currentDepth} exceeds maximum allowed depth of ${maxAllowedDepth} (maxDepth)`,
        path: nodePath,
        nodeId: node.id,
      });
    }

    if (totalNodeCount > maxAllowedNodes) {
      // Told once, at the first node over the limit, and not for each of the nodes after it.
      if (totalNodeCount === maxAllowedNodes + 1) {
        issues.push({
          code: "NODE_COUNT_EXCEEDED",
          message: `Total node count exceeds maximum allowed limit of ${maxAllowedNodes} (maxNodeCount)`,
          path: nodePath,
          nodeId: node.id,
        });
      }
      // Early return to prevent pathological recursion
      return;
    }

    // 1. Unique ID check
    if (!node.id || typeof node.id !== "string" || node.id.trim() === "") {
      issues.push({
        code: "EMPTY_NODE_ID",
        message: `Node at ${nodePath} has an empty or missing id`,
        path: nodePath,
      });
    } else if (seenNodeIds.has(node.id)) {
      issues.push({
        code: "DUPLICATE_NODE_ID",
        message: `Duplicate node ID "${node.id}" detected at ${nodePath}`,
        path: nodePath,
        nodeId: node.id,
      });
    } else {
      seenNodeIds.add(node.id);
    }

    // 2. Component type validation (if strict). The registry finds a type as it is written.
    if (strictComponents && node.type) {
      const normalized = normalizeComponentName(node.type);
      const isKnown = knownComponents
        ? knownComponents.has(node.type) || knownComponents.has(normalized)
        : DEFAULT_KNOWN_TYPES.has(node.type);

      if (!isKnown) {
        const registered = knownComponents ? undefined : DEFAULT_TYPE_BY_NORMALIZED_NAME.get(normalized);
        const hint = registered ? `. A type is matched as it is written, and the catalog holds "${registered}".` : "";
        issues.push({
          code: "UNKNOWN_COMPONENT_TYPE",
          message: `Component type "${node.type}" is not recognized in component catalog${hint}`,
          path: `${nodePath}.type`,
          nodeId: node.id,
        });
      }
    }

    // 3. DataSource reference check
    if (node.props && typeof node.props === "object") {
      const dsRef = node.props.dataSource;
      if (typeof dsRef === "string" && dsRef.trim() !== "") {
        if (!declaredDataSources.has(dsRef)) {
          issues.push({
            code: "UNDECLARED_DATASOURCE",
            message: `Node "${node.id}" references dataSource "${dsRef}" which is not declared in document.dataSources`,
            path: `${nodePath}.props.dataSource`,
            nodeId: node.id,
          });
        }
      }
    }

    if (node.repeat?.dataSource) {
      const repeatDs = node.repeat.dataSource;
      if (typeof repeatDs === "string" && repeatDs.trim() !== "") {
        if (!declaredDataSources.has(repeatDs)) {
          issues.push({
            code: "UNDECLARED_DATASOURCE",
            message: `Node "${node.id}" repeat references dataSource "${repeatDs}" which is not declared in document.dataSources`,
            path: `${nodePath}.repeat.dataSource`,
            nodeId: node.id,
          });
        }
      }
    }

    // 4. Bindings and expressions in props, style, bindings and the visibility condition
    const place: Place = { nodeId: node.id, inAction: false };
    if (node.props) {
      checkProps(node, `${nodePath}.props`, place);
    }
    if (node.style) {
      checkBindings(node.style, `${nodePath}.style`, place);
    }
    if (node.bindings) {
      checkBindings(node.bindings, `${nodePath}.bindings`, place);
    }
    if (isRecord(node.visibility) && hasOwn(node.visibility, "condition")) {
      checkExpressionAt(node.visibility.condition, `${nodePath}.visibility.condition`, place);
    }

    // 5. Events / actions check
    if (node.events) {
      checkEvents(node.events, `${nodePath}.events`, node.id);
    }

    // Walk children
    if (Array.isArray(node.children)) {
      for (let i = 0; i < node.children.length; i++) {
        walkNode(node.children[i], currentDepth + 1, `${nodePath}.children[${i}]`);
      }
    }

    // Walk slots
    if (node.slots && typeof node.slots === "object") {
      for (const [slotName, slotNodes] of Object.entries(node.slots)) {
        if (Array.isArray(slotNodes)) {
          for (let i = 0; i < slotNodes.length; i++) {
            walkNode(slotNodes[i], currentDepth + 1, `${nodePath}.slots.${slotName}[${i}]`);
          }
        }
      }
    }
  }

  function walkDocument() {
    if (doc.root && typeof doc.root === "object") {
      walkNode(doc.root, 1, "root");
    }

    // Definitions are templates of nodes that the tree reuses.
    if (doc.definitions && typeof doc.definitions === "object") {
      for (const [defKey, defNode] of Object.entries(doc.definitions)) {
        if (defNode && typeof defNode === "object") {
          walkNode(defNode, 1, `definitions.${defKey}`);
        }
      }
    }
  }

  // A value can be nested deeper than the call stack holds, which is no reason to throw.
  const { tooDeep } = checkNested(walkDocument);
  if (tooDeep !== undefined) issues.push({ code: "TREE_DEPTH_EXCEEDED", message: tooDeep });

  if (countRenderedNodes(doc.root, { definitions, data: doc.dataSources }, maxRenderedNodes) > maxRenderedNodes) {
    issues.push({
      code: "NODE_COUNT_EXCEEDED",
      message: `The document renders more nodes than the maximum allowed limit of ${maxRenderedNodes} (maxRenderedNodeCount)`,
      path: "root",
    });
  }

  return {
    valid: issues.length === 0,
    issues,
    nodeCount: totalNodeCount,
    maxDepth: observedMaxDepth,
  };
}
