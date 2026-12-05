/// What the actions of the spec pass to a host, and what a host passes back.
library;

/// A `mutate` action as a host receives it, with every resolvable value resolved.
class MutationRequest {
  /// `create`, `update`, `delete` or `transition`.
  final String operation;

  /// The collection or doctype key the host adapter understands.
  final String collection;

  /// The record's id, a `String` or a `num`. Every operation but `create` has one.
  final Object? id;
  final Map<String, dynamic>? payload;

  /// The transition's name, which `transition` has.
  final String? transition;
  final num? version;

  const MutationRequest({
    required this.operation,
    required this.collection,
    this.id,
    this.payload,
    this.transition,
    this.version,
  });

  /// The request as `event.request` of an `onError` action reads it.
  Map<String, dynamic> toMap() => <String, dynamic>{
        'operation': operation,
        'collection': collection,
        if (id != null) 'id': id,
        if (payload != null) 'payload': payload,
        if (transition != null) 'transition': transition,
        if (version != null) 'version': version,
      };
}

/// A host handler throws this to give a failure a code, and messages for fields of a form.
class ActionException implements Exception {
  final String message;
  final String? code;
  final Map<String, String>? fields;

  const ActionException(this.message, {this.code, this.fields});

  @override
  String toString() => message;
}
