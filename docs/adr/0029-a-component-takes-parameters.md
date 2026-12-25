# ADR-0029: A component takes parameters and has variants

* **Status:** Accepted (2026-12-25)
* **Deciders:** Project maintainers
* **Project:** uidl-runtime

## Context

A document can write a part of its screen once, in `definitions`, and show it many times with `componentId`. An instance could change only the root of what it shows: its props, its style, its events, and its children as a whole. A card with a title, an amount and a button could not be told its title, because the title is a node inside the card.

Authors had three ways around that, and each gave up the reuse:

- Replace all children of the instance, which repeats the content of the definition.
- Let the definition read a fixed place in the state, so two instances on a screen show the same.
- Put the instance in a repeat of one row and read `local`, which works for data and not for actions.

A look that depends on a choice (a badge that is calm or loud) needed one definition for each choice. Actions had no way in at all, so a component with a button knew what the button does everywhere.

## Decision

1. **A definition declares `params`, and an instance gives `args`.** The content reads `param.<name>`. A parameter has a type, and can have a description, a default, an `enum`, and be required. The types are for the validator and for tools. A runtime does not convert values.
2. **An instance is a copy with the arguments written into it.** Every runtime replaces `param` before it evaluates anything, so `param` is no sixth render scope. The evaluator, the store and the action interpreter know nothing of it, and a node that is passed through three components needs no chain of scopes.
3. **A value that was computed is data.** What the document wrote as an argument stands where the parameter is read. What came out of a binding or an expression is put there as a literal, and a field that takes only what the document writes refuses it: a state path, the address of a request. A row can hold the text of a binding or an action, and it stays text (ADR-0014).
4. **Actions are a type of parameter.** An instance gives one action or a list, and the content puts them where an action stands. They come from the document only.
5. **`param` is read in a fixed list of places**, which `rendering.md` and `actions.md` name. Style is not one of them. A choice that changes the look is a variant, which names the choices one by one, so a tool can show them and the validator can check them.
6. **`variants` changes nodes by their id**, for a parameter with an `enum` or a boolean. It can change props, style, arguments, the condition and the theme variant. It cannot add or remove nodes; a condition does that.
7. **The shared suite has a class `event`.** Its cases fire events of a rendered document and compare the state after them. Until now no shared case covered what happens between a rendered node and an action, and parameters live there. Every runtime runs the class.

## Alternatives

| Alternative | Why not |
|---|---|
| `param` as a sixth render scope that every evaluation reads | A child that is given to a component reads the parameters of the place where it was written, so each node would carry a scope of its own through rendering, events and late actions. Four runtimes would have to agree on all of that. A copy settles it once |
| Text templates such as `"Hello {name}"` in any string | They turn data into text without a type, and a document would need escapes. Expressions exist for that |
| Read `param` at any depth of every value | A nested value is passed on as it is written, everywhere (`rendering.md`, step 4). An exception for one prefix would make `{"$bind": ...}` inside a row of a table mean two things |
| Convert an argument to the type of its parameter | Each language converts in its own way. An author sees the mismatch in the validator, where the document is written |
| Variants as whole alternative trees | A change to the component would have to be made in each tree |
| Let a component keep state of its own | It needs an identity for each instance and rules for what happens to it in a repeat. A component is told the path it writes, and the state stays in one place |

## Consequences

- A document without `params` and `variants` renders as before. A definition that has them needs a runtime of this version; an older one shows undefined values where `param` is read.
- A new rule about where `param` is read needs a shared case, as every rule about nodes does (ADR-0027).
- The validator knows more: a parameter that is not declared, an argument of the wrong type, a required one that is missing, a choice that does not exist, a node that a variant names and the component does not have.
- A component of one document cannot be used in another yet. That is the next decision, and it can build on this one: parameters are what makes a shared component worth sharing.
