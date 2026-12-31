# Changelog

## Unreleased

- `command` writes the field errors of a refusal to `fieldErrorsPath`, as `mutate` does.
- `DescriptionList` is a widget type that the host is handed.
- The first version: reading and checking a document, bindings and expressions, the resolved tree
  of widgets, state, themes, every action of UIDL 1.0, and `$query` data sources.
- Components take parameters and have variants (ADR-0029): a definition declares `params` and
  `variants`, an instance gives `args`, and the nodes inside read them as `param.<name>`.
