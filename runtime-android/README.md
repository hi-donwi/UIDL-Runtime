# UIDL Android Native Runtime

Native Kotlin / Android Jetpack Compose runtime engine for UIDL (User Interface Definition Language) documents.

## Architecture

The runtime provides a layered architecture:
- **`model/`**: Pure Kotlin data structures for UIDL AST (`UidlDocument`, `UidlNode`, `UidlVisibility`, `UidlRepeat`).
- **`parser/`**: Schema-compliant document deserializer and validator (`UidlParser`).
- **`evaluator/`**: Expression evaluator for every operator and aggregate of `spec/semantics/expressions.md`, with a depth limit of 64 (`ExpressionEvaluator`).
- **`binding/`**: Scope-chain dot-notation path resolver, string template interpolator, and state mutation engine (`BindingResolver`).
- **`actions/`**: Runs every action of `spec/semantics/actions.md` (`ActionDispatcher`), and hands what only the host can do to its `HostRequestHandler`.
- **`data/`**: The rows of the document's data sources, and their envelopes in `state.$data` (`DataSources`).
- **`compose/`**: Clean abstraction interface for Android Jetpack Compose component registration and rendering. `NodeRules` decides which nodes a document shows, as [`spec/semantics/rendering.md`](../spec/semantics/rendering.md) says, and `ComponentParams` gives each instance of a definition its arguments and variants.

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

### Actions

```kotlin
session.actions.onRequest = HostRequestHandler { request, reply ->
    scope.launch {                          // any library for background work, or none
        try {
            val answer = when (request) {
                is HostRequest.Mutate -> backend.write(request)
                is HostRequest.Command -> commands.run(request.name, request.payload)
                is HostRequest.Download -> downloads.start(request.url, request.filename)
                is HostRequest.Query -> backend.rows(request.query)   // a list, or a map with rows and total
                is HostRequest.Api -> http.call(request)
            }
            reply.succeed(answer)           // on the thread that shows the document
        } catch (error: ConflictException) {
            reply.fail(HostFailure("Changed by someone else", code = "conflict"))
        }
    }
}
session.actions.onNavigate = { route, params -> navigator.open(route, params) }
session.actions.onSnackbar = { message -> snackbars.show(message) }
session.actions.onStateChanged = { session.loadSources(); show(session.render()) }
session.actions.apiHosts = setOf("api.example.com")    // `api` reaches no other host name
session.actions.apiOrigin = "https://api.example.com"  // stands before an address such as /v1/orders

session.loadSources()                       // asks for the rows of the `$query` sources
```

A request without `onRequest` is refused. The runtime writes the status, the result and the failure to the
paths the action names, and then runs its `onSuccess` or `onError`. When a source is asked again before it
answered, only the latest answer counts. A host that loads its rows by itself needs no `onRequest` for them:
it calls `setRows`.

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
- Unit tests for AST parser, expression evaluator, binding resolver, and actions with their host requests.
- Full cross-platform conformance test suite (139 active test fixtures across 10 domains: expression, condition, binding, action, action-exec, error, render, event, data, theme).
