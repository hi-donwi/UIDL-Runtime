#!/usr/bin/env node
/**
 * Spec validation script.
 *
 * - Compiles every *.schema.json under spec/schema/ and conformance/schema/ (draft 2020-12).
 * - Validates every real shipped document against document.schema.json.
 * - Validates every conformance case against the case schema, and the document of each render
 *   and event case like a shipped one.
 * - Validates every expression against expression.schema.json: the input of each expression and
 *   condition case, and each visibility condition and `$expr` of the shipped documents. A case
 *   marked `malformed` must be rejected.
 * - Validates every exported theme (conformance/themes) against theme.schema.json.
 *
 * Zero network: it only parses identifiers. Exit 1 on the first failure.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, dirname, basename } from "node:path";
import { fileURLToPath } from "node:url";
import Ajv2020 from "ajv/dist/2020.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

const scan = (dir, suffix) => {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...scan(full, suffix));
    else if (entry.endsWith(suffix)) out.push(full);
  }
  return out;
};

const scanJson = (dir) => scan(dir, ".json");

const load = (file) => JSON.parse(readFileSync(file, "utf8"));

const sherpa = new Ajv2020({ strict: true, allErrors: true, allowUnionTypes: true });
const errors = [];
const schemaFiles = [...scan(join(root, "spec", "schema"), ".schema.json"), ...scan(join(root, "conformance", "schema"), ".schema.json")];
for (const schemaFile of schemaFiles) {
  const schema = load(schemaFile);
  try {
    sherpa.addSchema(schema);
  } catch (error) {
    errors.push(`schema load failed for ${basename(schemaFile)}:\n  ${error.message}`);
  }
}
for (const schemaFile of schemaFiles) {
  const schema = load(schemaFile);
  try {
    if (!sherpa.getSchema(schema.$id)) {
      errors.push(`schema compile failure for ${basename(schemaFile)}: not registered`);
    } else {
      console.log(`schema ok  ${basename(schemaFile)}`);
    }
  } catch (error) {
    errors.push(`schema compile failed for ${schemaFile}:\n  ${error.message}`);
  }
}

const validateExpression = sherpa.getSchema("https://uidl.dev/schema/v1/expression.schema.json");
const describeErrors = (validate) =>
  validate.errors
    .slice(0, 5)
    .map((e) => `${e.instancePath || "/"} ${e.message}`)
    .join("\n  ");

const nodesOf = (node) => {
  if (!node || typeof node !== "object") return [];
  const below = [...(node.children ?? []), ...Object.values(node.slots ?? {}).flat()];
  return [node, ...below.flatMap(nodesOf)];
};

/** The `$expr` wrappers in a value, leaving alone the data of a `literal`. */
const wrappedExpressions = (value, at) => {
  if (Array.isArray(value)) return value.flatMap((item, index) => wrappedExpressions(item, `${at}[${index}]`));
  if (value === null || typeof value !== "object" || Object.hasOwn(value, "literal")) return [];
  if (Object.hasOwn(value, "$expr") && Object.keys(value).length === 1) return [[at, value]];
  return Object.entries(value).flatMap(([key, inner]) => wrappedExpressions(inner, `${at}.${key}`));
};

/** Every expression of a document: the visibility condition of a node, and a `$expr` in its props or bindings. */
const expressionsOf = (doc) =>
  [doc.root, ...Object.values(doc.definitions ?? {})].flatMap(nodesOf).flatMap((node) => [
    ...(node.visibility && Object.hasOwn(node.visibility, "condition")
      ? [[`node ${node.id} visibility.condition`, node.visibility.condition]]
      : []),
    ...wrappedExpressions(node.props, `node ${node.id} props`),
    ...wrappedExpressions(node.bindings, `node ${node.id} bindings`),
  ]);

const validateDocument = sherpa.getSchema("https://uidl.dev/schema/v1/document.schema.json");
const templateDocs = scanJson(join(root, "packages", "templates", "src", "documents"));
let documentExpressionCount = 0;
/** Validates a document, and the expressions in it, which its schema leaves open. */
const checkDocument = (doc, name) => {
  if (!validateDocument(doc)) {
    errors.push(`document invalid ${name}:\n  ${validateDocument.errors.map((e) => `${e.instancePath} ${e.message}`).join("\n  ")}`);
    return false;
  }
  for (const [at, expression] of expressionsOf(doc)) {
    documentExpressionCount += 1;
    if (!validateExpression(expression)) {
      errors.push(`expression invalid ${name} ${at}:\n  ${describeErrors(validateExpression)}`);
    }
  }
  return true;
};
for (const docFile of templateDocs) {
  if (checkDocument(load(docFile), basename(docFile))) console.log(`document ok ${basename(docFile)}`);
}
if (errors.length === 0) {
  console.log(`all ${templateDocs.length} documents validate against document.schema.json`);
  console.log(`all ${documentExpressionCount} expressions of the documents validate against expression.schema.json`);
}

const caseSchema = join(root, "conformance", "schema", "conformance-case.schema.json");
const validateCase = sherpa.getSchema("https://uidl.dev/schema/v1/conformance-case.schema.json");
let caseCount = 0;
let caseExpressionCount = 0;
for (const glob of scanJson(join(root, "conformance", "cases"))) {
  const data = load(glob);
  if (!validateCase(data)) {
    errors.push(`case invalid ${glob}: ${validateCase.errors.map((e) => `${e.instancePath} ${e.message}`).join(", ")}`);
    continue;
  }
  caseCount += 1;
  if (data.class === "render" || data.class === "event") checkDocument(data.input, basename(glob));
  if (data.class !== "expression" && data.class !== "condition") continue;
  caseExpressionCount += 1;
  const accepted = validateExpression(data.input);
  if (data.malformed === true && accepted) {
    errors.push(`case ${basename(glob)} is marked malformed, but expression.schema.json accepts its input`);
  } else if (data.malformed !== true && !accepted) {
    errors.push(`case ${basename(glob)}: expression.schema.json rejects its input:\n  ${describeErrors(validateExpression)}`);
  }
}
if (errors.length === 0) {
  console.log(`conformance: ${caseCount} cases validated`);
  console.log(`conformance: the inputs of ${caseExpressionCount} expression and condition cases checked against expression.schema.json`);
}

const validateTheme = sherpa.getSchema("https://uidl.dev/schema/v1/theme.schema.json");
let themeCount = 0;
for (const themeFile of scanJson(join(root, "conformance", "themes"))) {
  const data = load(themeFile);
  if (!validateTheme(data)) {
    errors.push(`theme invalid ${themeFile}: ${validateTheme.errors.map((e) => `${e.instancePath} ${e.message}`).join(", ")}`);
  } else themeCount += 1;
}
if (errors.length === 0) console.log(`conformance: ${themeCount} themes validated`);

if (errors.length > 0) {
  console.error(`\n[schema-validate] ${errors.length} problem(s)`);
  for (const error of errors) console.error(error);
  process.exit(1);
}
console.log("validate:spec OK");