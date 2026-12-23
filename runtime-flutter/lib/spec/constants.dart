const String uidlSpecVersion = '1.0';
const int maxExpressionDepth = 64;

/// How many nodes one build shows, unless the host sets another limit (ADR-0026).
const int maxRenderedNodeCount = 100000;

/// How deep the nodes a build shows may be nested.
const int maxRenderedNodeDepth = 256;
final RegExp documentVersionPattern = RegExp(r'^(\d+)\.(\d+)(\.\d+)?$');
