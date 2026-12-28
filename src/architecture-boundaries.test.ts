import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { parse } from "@babel/parser";
import { describe, expect, it } from "vitest";

type AstNode = Record<string, unknown>;

function sourceAst(file: string) {
  const source = readFileSync(fileURLToPath(new URL(`./${file}`, import.meta.url)), "utf8");
  return parse(source, { sourceType: "module", plugins: ["typescript"] });
}

function relativeImports(file: string): string[] {
  const imports: string[] = [];
  visit(sourceAst(file).program, (node) => {
    const source = node.source;
    if (
      (node.type === "ImportDeclaration" || node.type === "ExportNamedDeclaration" ||
        node.type === "ExportAllDeclaration") &&
      source !== null && typeof source === "object" &&
      typeof (source as AstNode).value === "string"
    ) {
      const value = (source as AstNode).value as string;
      if (value.startsWith(".")) imports.push(value);
    }
  });
  return imports;
}

function productionModuleGraph(): Map<string, string[]> {
  const directory = dirname(fileURLToPath(import.meta.url));
  const sourceFiles = readdirSync(directory)
    .filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts") && !file.endsWith(".d.ts"));
  const sourceSet = new Set(sourceFiles);
  return new Map(sourceFiles.sort().map((file) => [
    file,
    [...new Set(relativeImports(file).flatMap((specifier) => {
      const target = resolve(directory, specifier.replace(/\.js$/, ".ts"));
      const targetFile = target.slice(directory.length + 1);
      return sourceSet.has(targetFile) ? [targetFile] : [];
    }))].sort(),
  ]));
}

function renderProductionModuleGraph(graph: Map<string, string[]>): string {
  return [...graph]
    .map(([module, dependencies]) =>
      dependencies.length === 0
        ? `src/${module}`
        : [`src/${module}`, ...dependencies.map((dependency) => `  -> src/${dependency}`)].join("\n"),
    )
    .join("\n");
}

function findDependencyCycle(graph: Map<string, string[]>): string[] | undefined {
  const complete = new Set<string>();
  const visiting = new Set<string>();
  const path: string[] = [];

  function visitModule(module: string): string[] | undefined {
    if (visiting.has(module)) {
      const start = path.indexOf(module);
      return [...path.slice(start), module];
    }
    if (complete.has(module)) return undefined;
    visiting.add(module);
    path.push(module);
    for (const dependency of graph.get(module) ?? []) {
      const cycle = visitModule(dependency);
      if (cycle) return cycle;
    }
    path.pop();
    visiting.delete(module);
    complete.add(module);
    return undefined;
  }

  for (const module of graph.keys()) {
    const cycle = visitModule(module);
    if (cycle) return cycle;
  }
  return undefined;
}

function visit(node: unknown, inspect: (value: AstNode) => void): void {
  if (Array.isArray(node)) {
    node.forEach((child) => visit(child, inspect));
    return;
  }
  if (node === null || typeof node !== "object") return;
  const value = node as AstNode;
  inspect(value);
  Object.values(value).forEach((child) => visit(child, inspect));
}

function importsName(file: string, modulePath: string, name: string): boolean {
  const ast = sourceAst(file);
  let found = false;
  visit(ast.program, (node) => {
    if (node.type !== "ImportDeclaration" || node.source === null || typeof node.source !== "object") {
      return;
    }
    const source = node.source as AstNode;
    const specifiers = Array.isArray(node.specifiers) ? node.specifiers : [];
    found ||= source.value === modulePath && specifiers.some((specifier) => {
      if (specifier === null || typeof specifier !== "object") return false;
      const imported = (specifier as AstNode).imported;
      return imported !== null && typeof imported === "object" &&
        (imported as AstNode).name === name;
    });
  });
  return found;
}

function reExportsName(file: string, modulePath: string, name: string): boolean {
  let found = false;
  visit(sourceAst(file).program, (node) => {
    if (
      node.type !== "ExportNamedDeclaration" ||
      node.source === null ||
      typeof node.source !== "object"
    ) {
      return;
    }
    const source = node.source as AstNode;
    const specifiers = Array.isArray(node.specifiers) ? node.specifiers : [];
    found ||= source.value === modulePath && specifiers.some((specifier) => {
      if (specifier === null || typeof specifier !== "object") return false;
      const exported = (specifier as AstNode).exported;
      return exported !== null && typeof exported === "object" &&
        (exported as AstNode).name === name;
    });
  });
  return found;
}

function hasRegExpConstructor(file: string): boolean {
  let found = false;
  visit(sourceAst(file).program, (node) => {
    if (node.type !== "NewExpression" || node.callee === null || typeof node.callee !== "object") {
      return;
    }
    const callee = node.callee as AstNode;
    found ||= callee.type === "Identifier" && callee.name === "RegExp";
  });
  return found;
}

function hasLegacyAgentNormalizer(file: string): boolean {
  let found = false;
  visit(sourceAst(file).program, (node) => {
    if (node.type !== "FunctionDeclaration" || node.id === null || typeof node.id !== "object") {
      return;
    }
    const id = node.id as AstNode;
    found ||= id.name === "normalizeAgentIds" || id.name === "normalizeTargetAgents";
  });
  return found;
}

function hasLocalTypeAlias(file: string, names: readonly string[]): boolean {
  let found = false;
  visit(sourceAst(file).program, (node) => {
    if (node.type !== "TSTypeAliasDeclaration" || node.id === null || typeof node.id !== "object") {
      return;
    }
    found ||= names.includes((node.id as AstNode).name as string);
  });
  return found;
}

function hasLocalFunction(file: string, name: string): boolean {
  let found = false;
  visit(sourceAst(file).program, (node) => {
    if (node.type !== "FunctionDeclaration" || node.id === null || typeof node.id !== "object") {
      return;
    }
    found ||= (node.id as AstNode).name === name;
  });
  return found;
}

function hasLocalVariable(file: string, name: string): boolean {
  let found = false;
  visit(sourceAst(file).program, (node) => {
    if (node.type !== "VariableDeclarator" || node.id === null || typeof node.id !== "object") {
      return;
    }
    found ||= (node.id as AstNode).name === name;
  });
  return found;
}

function callsName(file: string, functionName: string, callName: string): boolean {
  const ast = sourceAst(file);
  let found = false;
  visit(ast.program, (node) => {
    if (node.type !== "FunctionDeclaration" || node.id === null || typeof node.id !== "object") {
      return;
    }
    if ((node.id as AstNode).name !== functionName) return;
    visit(node.body, (nested) => {
      if (nested.type !== "CallExpression" || nested.callee === null || typeof nested.callee !== "object") {
        return;
      }
      found ||= (nested.callee as AstNode).name === callName;
    });
  });
  return found;
}

describe("architecture boundaries", () => {
  it("routes UI and Agent model selection through one filter policy", () => {
    for (const file of ["model-fetch.ts", "settings-view.ts"]) {
      expect(importsName(file, "./filter-policy.js", "evaluateModelFilter")).toBe(true);
      expect(hasRegExpConstructor(file)).toBe(false);
    }
  });

  it("routes config, operations, and UI Agent IDs through one normalizer", () => {
    for (const file of ["model-fetch.ts", "operations.ts", "settings-view.ts"]) {
      expect(importsName(file, "./agent-targets.js", "normalizeTargetAgentIds")).toBe(true);
      expect(hasLegacyAgentNormalizer(file)).toBe(false);
    }
  });

  it("uses required session DTO fields from the operation schema", () => {
    expect(importsName("settings-view.ts", "./schemas.js", "AffectedSession")).toBe(false);
    expect(hasLocalTypeAlias("settings-view.ts", ["ApplyPlanWithSessions", "ApplyOutputWithSessions"]))
      .toBe(false);
    expect(hasLocalTypeAlias("settings-view.test.ts", ["ApplyPlanWithSessions", "AffectedSession"]))
      .toBe(false);
  });

  it("keeps Agent config projection in its owning module", () => {
    for (const file of ["model-references.ts", "operations.ts", "session-cleanup.ts"]) {
      expect(importsName(file, "./agent-config.js", "listConfiguredAgentEntries")).toBe(true);
    }
    expect(hasLocalFunction("model-fetch.ts", "listConfiguredAgentEntries")).toBe(false);
  });

  it("keeps Agent config writers on authored entries while reference scans may read projections", () => {
    expect(importsName("model-references.ts", "./agent-config.js", "listAuthoredAgentEntries"))
      .toBe(true);
    expect(callsName("model-fetch.ts", "syncConfiguredModelPolicyAllow", "listAuthoredAgentEntries"))
      .toBe(true);
    expect(callsName("model-fetch.ts", "syncAgentModelEntries", "listAuthoredAgentEntries"))
      .toBe(true);
    expect(callsName("model-references.ts", "migrateModelRefEntries", "listAuthoredAgentEntries"))
      .toBe(true);
    expect(callsName("model-references.ts", "forEachExplicitModelReference", "listConfiguredAgentEntries"))
      .toBe(true);
    expect(callsName("model-references.ts", "forEachExplicitModelReference", "listAuthoredAgentEntries"))
      .toBe(true);
  });

  it("keeps model-reference semantics owned by the model-reference module", () => {
    expect(importsName("model-fetch.ts", "./model-references.js", "toModelRef")).toBe(true);
    for (const name of [
      "applyModelReferenceProtection",
      "collectCaseVariantRelations",
      "collectModelReferenceUsages",
      "migrateModelRefEntries",
      "resolveDefaultModelRef",
      "rewriteModelReferences",
      "validateReferenceRewrites",
    ]) {
      expect(hasLocalFunction("model-fetch.ts", name)).toBe(false);
    }
    expect(importsName("operations.ts", "./model-references.js", "validateReferenceRewrites"))
      .toBe(true);
    expect(hasLocalFunction("operations.ts", "normalizeReferenceRewrites")).toBe(false);
  });

  it("keeps provider row mapping and catalog response parsing in the catalog module", () => {
    expect(importsName("model-fetch.ts", "./model-catalog.js", "mapFetchedRows")).toBe(true);
    expect(importsName("model-fetch.ts", "./model-catalog.js", "extractModelCatalogPage"))
      .toBe(true);
    for (const name of ["mapFetchedRows", "extractModelCatalogPage", "createDefaultModel"]) {
      expect(hasLocalFunction("model-fetch.ts", name)).toBe(false);
    }
    const catalogDependencies = productionModuleGraph().get("model-catalog.ts") ?? [];
    expect(catalogDependencies).toEqual([]);
    for (const name of ["ModelDefinitionLike", "ProviderLike", "createDefaultModel", "mapFetchedRows"]) {
      expect(reExportsName("model-fetch.ts", "./model-catalog.js", name)).toBe(true);
    }
  });

  it("keeps protected-reference review decisions in their UI-domain module", () => {
    for (const name of [
      "buildReferenceRewrites",
      "buildRewriteCandidates",
      "defaultRewriteChoice",
    ]) {
      expect(importsName("settings-view.ts", "./reference-review.js", name)).toBe(false);
      expect(hasLocalFunction("settings-view.ts", name)).toBe(false);
      expect(hasLocalFunction("reference-review.ts", name)).toBe(true);
    }
    expect(hasLocalFunction("reference-review.ts", "caseVariantChoice")).toBe(true);
    expect(hasLocalFunction("settings-view.ts", "caseVariantChoice")).toBe(false);
    expect((productionModuleGraph().get("reference-review.ts") ?? [])).toEqual(["schemas.ts"]);
  });

  it("keeps settings UI copy and backend error presentation in one message catalog", () => {
    expect(importsName("settings-view.ts", "./ui-messages.js", "messagesFor")).toBe(true);
    expect(importsName("settings-view.ts", "./ui-messages.js", "interfaceLanguage")).toBe(true);
    expect(importsName("settings-view.ts", "./ui-messages.js", "translateBackendError"))
      .toBe(true);
    expect(hasLocalTypeAlias("settings-view.ts", ["InterfaceMessages", "InterfaceLanguage"]))
      .toBe(false);
    for (const name of ["messagesFor", "interfaceLanguage", "translateBackendError"]) {
      expect(hasLocalFunction("settings-view.ts", name)).toBe(false);
    }
    for (const name of ["ENGLISH_MESSAGES", "CHINESE_MESSAGES"]) {
      expect(hasLocalVariable("settings-view.ts", name)).toBe(false);
    }
    expect((productionModuleGraph().get("ui-messages.ts") ?? [])).toEqual([
      "model-catalog.ts",
      "operation-errors.ts",
    ]);
    expect(importsName("ui-messages.ts", "./operation-errors.js", "MODEL_FETCH_ERROR_CODES"))
      .toBe(true);
  });

  it("preserves feature action error codes through the plugin-owned client boundary", () => {
    expect(importsName("settings-view.ts", "./feature-client.js", "createModelFetchFeatureClient"))
      .toBe(true);
    expect(importsName("feature-client.ts", "openclaw/plugin-sdk/feature-contract", "createFeatureClient"))
      .toBe(true);
    expect(importsName("feature-client.ts", "./operation-errors.js", "ModelFetchOperationError"))
      .toBe(true);
    expect((productionModuleGraph().get("feature-client.ts") ?? [])).toEqual([
      "contract.ts",
      "operation-errors.ts",
    ]);
    expect((productionModuleGraph().get("operation-errors.ts") ?? [])).toEqual([]);
    expect(importsName("operations.ts", "./operation-errors.js", "MODEL_FETCH_OPERATION_ERROR_MESSAGES"))
      .toBe(true);
    expect(importsName("ui-messages.ts", "./operation-errors.js", "MODEL_FETCH_OPERATION_ERROR_MESSAGES"))
      .toBe(true);
    expect(hasLocalFunction("settings-view.ts", "messageForError")).toBe(false);
  });

  it("resolves provider filter and Agent strategy from one config source", () => {
    for (const file of ["agent-tool.ts", "operations.ts"]) {
      expect(importsName(file, "./provider-strategy.js", "resolveProviderStrategy")).toBe(true);
      expect(hasLocalFunction(file, "resolveProviderFilter")).toBe(false);
      expect(hasLocalFunction(file, "resolveProviderTargetAgents")).toBe(false);
    }
    expect(hasLocalFunction("model-fetch.ts", "resolveProviderFilter")).toBe(false);
    expect(hasLocalFunction("model-fetch.ts", "resolveProviderTargetAgents")).toBe(false);
  });

  it("keeps the production module graph acyclic and the UI independent of server writers", () => {
    const graph = productionModuleGraph();
    expect(findDependencyCycle(graph)).toBeUndefined();

    const serverOnlyModules = new Set([
      "agent-tool.ts",
      "model-fetch.ts",
      "model-replacement.ts",
      "operations.ts",
      "session-cleanup.ts",
    ]);
    for (const uiModule of ["control-ui.ts", "settings-view.ts"]) {
      expect((graph.get(uiModule) ?? []).filter((dependency) => serverOnlyModules.has(dependency)))
        .toEqual([]);
    }
  });

  it("keeps the documented production module graph complete and current", () => {
    const graph = productionModuleGraph();
    const documentation = readFileSync(
      fileURLToPath(new URL("../docs/architecture/README.md", import.meta.url)),
      "utf8",
    );
    const documentedGraph = /```text\n([\s\S]*?)\n```/.exec(documentation)?.[1];
    expect(documentedGraph).toBe(renderProductionModuleGraph(graph));
  });
});
