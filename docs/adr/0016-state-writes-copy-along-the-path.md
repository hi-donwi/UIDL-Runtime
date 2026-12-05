# ADR-0016: A state write copies along its path and changes nothing in place

* **Status:** Accepted (2026-12-04)
* **Deciders:** Project maintainers
* **Project:** uidl-runtime

## Context

`state.md` calls `state` the document's model, "mutable via actions". Up to 0.1.18 the reference store took that literally for everything below the top level: `setState("form.customer", …)` made a new top-level object and then wrote into the `form` object that was already there. Three faults followed:

1. **The initial state was changed.** `createDocumentState(document.state)` shares the nested objects of `document.state`, so a write changed the host's document. `resetState()` restored the top-level keys only, and a document mounted a second time started from what the first mount had left behind.
2. **Two stores made from one document shared nested state.**
3. **Nothing could be compared.** A state that was read before a write showed the new value afterwards, and a nested object was the same object before and after. A reader had no way to tell whether a write concerned it without comparing values deeply.

## Decision

1. **A write changes no object that the store was given or has handed out.** `setState` replaces the objects and lists along its path by copies that hold the new value. The exported `withValueAt(state, path, value)` is that write as a function.
2. **Every other value is carried over as the object it was.** After a write to `form.customer`, `state.form` is another object and `state.filters` is the same one. Object identity is what tells a reader whether a part of the state changed.
3. **Only plain objects and lists are copied.** That is all that JSON state holds (`state.md`, Serialization). Any other object on the path, such as a class instance the host put into the state, is written in place, because it cannot be copied without changing what it is.
4. **A host's own `DocumentStateStore` follows the same rule.** `UIDocumentRenderer` already needs `getValue()` to return the same object until the next write (ADR-0015).
5. `setByPath` stays exported and still writes into the object it is given. The store no longer uses it.

## Alternatives

| Alternative | Why not |
|---|---|
| Copy the initial state deeply when the store is made | Fixes the first two faults only. Reads still change under their readers, and identity still says nothing |
| Freeze the state in development | Finds a host that writes into the state, but does not make the store's own writes safe |
| An immutable data library | A dependency for one function of some twenty lines |
| Copy objects of any class along the path | A `Date` or a `Map` copied field by field is no longer one |

## Consequences

- `resetState()` restores nested values, stores made from the same object are independent, and a document's `state` is the same after it was mounted as before.
- A reader that keeps a value from `getValue()` keeps a snapshot. Code that held on to a nested object and expected to see later writes in it has to read again.
- A write costs one shallow copy per path segment. The path is short and the copies are of single objects, not of the state.
- Rendering each node on its own (planned) can compare the part of the state a node reads and skip the node when it is the same object.
- A write of the value that is already there still makes new objects and notifies the subscribers. Skipping it is left to that later work, where it can be measured.
