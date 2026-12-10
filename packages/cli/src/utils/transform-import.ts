import path from "path";
import { Project, ScriptKind } from "ts-morph";
import type { Config } from "../schema";

const project = new Project({
  compilerOptions: {},
});

// The file is parsed in memory under this name and dropped after use;
// nothing is written to disk.
function virtualSourcePath(filename: string): string {
  // Always use .ts extension to ensure proper parsing
  const baseName = path.basename(filename, path.extname(filename));
  return `/__mercurjs_transform__/${baseName}.ts`;
}

export type TransformOpts = {
  filename: string;
  raw: string;
  config: Config;
  isRemote?: boolean;
};

function getScriptKind(filename: string): ScriptKind {
  const ext = path.extname(filename).toLowerCase();
  switch (ext) {
    case ".tsx":
    case ".ts":
      // Use TS for JS files so import parsing works correctly
      return ScriptKind.TS;
    default:
      return ScriptKind.Unknown;
  }
}

export async function transformImports(opts: TransformOpts): Promise<string> {
  const ext = path.extname(opts.filename).toLowerCase();
  if (![".tsx", ".ts"].includes(ext)) {
    return opts.raw;
  }

  const scriptKind = getScriptKind(opts.filename);
  const sourceFile = project.createSourceFile(virtualSourcePath(opts.filename), opts.raw, {
    scriptKind,
    overwrite: true,
  });

  try {
    for (const specifier of sourceFile.getImportStringLiterals()) {
      const updated = updateImportAliases(
        specifier.getLiteralValue(),
        opts.config
      );
      specifier.setLiteralValue(updated);
    }

    return sourceFile.getText();
  } finally {
    project.removeSourceFile(sourceFile);
  }
}

function updateImportAliases(moduleSpecifier: string, config: Config) {
  // Backend aliases all resolve under config.aliases.api
  if (moduleSpecifier.startsWith("@/workflows/")) {
    const rest = moduleSpecifier.replace(/^@\/workflows\//, "");
    return `${config.aliases.api}/workflows/${rest}`;
  }
  if (moduleSpecifier === "@/workflows") {
    return `${config.aliases.api}/workflows`;
  }

  if (moduleSpecifier.startsWith("@/api/")) {
    const rest = moduleSpecifier.replace(/^@\/api\//, "");
    return `${config.aliases.api}/api/${rest}`;
  }
  if (moduleSpecifier === "@/api") {
    return `${config.aliases.api}/api`;
  }

  if (moduleSpecifier.startsWith("@/links/")) {
    const rest = moduleSpecifier.replace(/^@\/links\//, "");
    return `${config.aliases.api}/links/${rest}`;
  }
  if (moduleSpecifier === "@/links") {
    return `${config.aliases.api}/links`;
  }

  if (moduleSpecifier.startsWith("@/modules/")) {
    const rest = moduleSpecifier.replace(/^@\/modules\//, "");
    return `${config.aliases.api}/modules/${rest}`;
  }
  if (moduleSpecifier === "@/modules") {
    return `${config.aliases.api}/modules`;
  }

  if (moduleSpecifier.startsWith("@/lib/")) {
    const rest = moduleSpecifier.replace(/^@\/lib\//, "");
    return `${config.aliases.api}/lib/${rest}`;
  }
  if (moduleSpecifier === "@/lib") {
    return `${config.aliases.api}/lib`;
  }

  // Frontend aliases use their own config entry
  if (moduleSpecifier.startsWith("@/vendor/")) {
    const rest = moduleSpecifier.replace(/^@\/vendor\//, "");
    return `${config.aliases.vendor}/${rest}`;
  }
  if (moduleSpecifier === "@/vendor") {
    return config.aliases.vendor;
  }

  if (moduleSpecifier.startsWith("@/admin/")) {
    const rest = moduleSpecifier.replace(/^@\/admin\//, "");
    return `${config.aliases.admin}/${rest}`;
  }
  if (moduleSpecifier === "@/admin") {
    return config.aliases.admin;
  }

  return moduleSpecifier;
}
