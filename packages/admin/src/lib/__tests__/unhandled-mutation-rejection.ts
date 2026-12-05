import { readdirSync, readFileSync } from "node:fs"
import { join, relative } from "node:path"
import ts from "typescript"

// `await mutateAsync(data, { onError })` shows the error in onError and then
// rejects anyway; the form's handleSubmit rethrows it and nothing awaits the
// submit, so every failed save left an unhandled rejection behind. A call
// with callbacks uses `mutate`; a call whose result is awaited sits in a
// try/catch or ends in .catch().
const mutateAsyncNames = (sourceFile: ts.SourceFile): Set<string> => {
  const names = new Set<string>(["mutateAsync"])
  const visit = (node: ts.Node): void => {
    if (
      ts.isBindingElement(node) &&
      node.propertyName &&
      ts.isIdentifier(node.propertyName) &&
      node.propertyName.text === "mutateAsync" &&
      ts.isIdentifier(node.name)
    ) {
      names.add(node.name.text)
    }
    ts.forEachChild(node, visit)
  }
  visit(sourceFile)
  return names
}

const isMutateAsyncCall = (
  call: ts.CallExpression,
  names: Set<string>
): boolean => {
  const { expression } = call
  if (ts.isIdentifier(expression)) {
    return names.has(expression.text)
  }
  return (
    ts.isPropertyAccessExpression(expression) &&
    expression.name.text === "mutateAsync"
  )
}

const isCaught = (call: ts.CallExpression): boolean => {
  let node: ts.Node = call
  while (
    ts.isAwaitExpression(node.parent) ||
    ts.isParenthesizedExpression(node.parent)
  ) {
    node = node.parent
  }
  const { parent } = node
  if (
    ts.isPropertyAccessExpression(parent) &&
    parent.expression === node &&
    parent.name.text === "catch"
  ) {
    return true
  }

  let current: ts.Node = call
  while (current.parent && !ts.isSourceFile(current.parent)) {
    const owner = current.parent
    if (ts.isFunctionLike(owner)) {
      return false
    }
    if (
      ts.isTryStatement(owner) &&
      owner.tryBlock === current &&
      owner.catchClause
    ) {
      return true
    }
    current = owner
  }
  return false
}

export const findUnhandledMutations = (
  fileName: string,
  source: string
): string[] => {
  const sourceFile = ts.createSourceFile(
    fileName,
    source,
    ts.ScriptTarget.Latest,
    true
  )
  const names = mutateAsyncNames(sourceFile)
  const findings: string[] = []

  const visit = (node: ts.Node): void => {
    if (
      ts.isCallExpression(node) &&
      isMutateAsyncCall(node, names) &&
      !isCaught(node)
    ) {
      const { line } = sourceFile.getLineAndCharacterOfPosition(node.getStart())
      findings.push(`${fileName}:${line + 1}`)
    }
    ts.forEachChild(node, visit)
  }
  visit(sourceFile)

  return findings
}

const sourceFiles = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) {
      return entry.name === "__tests__" ? [] : sourceFiles(path)
    }
    return /\.tsx?$/.test(entry.name) && !/\.(spec|test)\.tsx?$/.test(entry.name)
      ? [path]
      : []
  })

const countByFile = (findings: string[]): Map<string, number> => {
  const counts = new Map<string, number>()
  for (const finding of findings) {
    const file = finding.slice(0, finding.lastIndexOf(":"))
    counts.set(file, (counts.get(file) ?? 0) + 1)
  }
  return counts
}

/** Uncaught mutateAsync calls per file under dirs, paths from root with forward slashes. */
export const unhandledMutationCounts = (
  root: string,
  dirs: string[]
): Map<string, number> =>
  countByFile(
    dirs.flatMap(sourceFiles).flatMap((file) =>
      findUnhandledMutations(
        relative(root, file).split("\\").join("/"),
        readFileSync(file, "utf8")
      )
    )
  )
