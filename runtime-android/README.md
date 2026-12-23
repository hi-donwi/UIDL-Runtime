# UIDL Android Native Runtime

Native Kotlin / Android Jetpack Compose runtime engine for UIDL (User Interface Definition Language) documents.

## Architecture

The runtime provides a layered architecture:
- **`model/`**: Pure Kotlin data structures for UIDL AST (`UidlDocument`, `UidlNode`, `UidlVisibility`, `UidlRepeat`).
- **`parser/`**: Schema-compliant document deserializer and validator (`UidlParser`).
- **`evaluator/`**: Expression evaluator for every operator and aggregate of `spec/semantics/expressions.md`, with a depth limit of 64 (`ExpressionEvaluator`).
- **`binding/`**: Scope-chain dot-notation path resolver, string template interpolator, and state mutation engine (`BindingResolver`).
- **`actions/`**: Event action dispatcher (`ActionDispatcher`) supporting sequential actions, branching, mutations, and navigation.
- **`data/`**: The rows of the document's data sources, and their envelopes in `state.$data` (`DataSources`).
- **`compose/`**: Clean abstraction interface for Android Jetpack Compose component registration and rendering. `NodeRules` decides which nodes a document shows, as [`spec/semantics/rendering.md`](../spec/semantics/rendering.md) says.

## Rendering a Document

```kotlin
val session = UidlDocumentSession(
    document = UidlParser.parse(json),
    data = mapOf("orders" to loadedOrders),
    session = mapOf("user" to currentUser),
    onFailure = { failure -> log(failure.nodeId, failure.message) }
)

val tree = session.render()                 // UidlRenderedNode: id, type, resolved props, children
session.click("save")                       // runs the onClick action of a node that was shown
session.setRows("orders", reloadedOrders)   // the next render shows these rows
```

Without `onFailure`, a node that names a type or a definition nobody knows fails the whole render with a
`UidlException`. With it, that node is left out and the host is told. A document may show 100,000 nodes; pass a
`UidlRenderContext` with another `maxRenderedNodes` to `UidlTreeRenderer.render` to change that.

## Requirements

- Java 21+
- Maven wrapper included (`./mvnw`)

## Running Tests

Run the full unit and cross-platform conformance suite:

```bash
./mvnw test
```

This runs:
- Unit tests for AST parser, expression evaluator, and binding resolver.
- Full cross-platform conformance test suite (125 active test fixtures across 9 domains: expression, condition, binding, action, action-exec, error, render, data, theme).
