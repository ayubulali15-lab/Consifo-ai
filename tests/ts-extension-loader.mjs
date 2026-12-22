import { access } from "node:fs/promises";

export async function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith(".") && context.parentURL?.startsWith("file:")) {
    try {
      const resolved = new URL(specifier, context.parentURL);
      if (!/\.[cm]?js$|\.ts$/.test(resolved.pathname)) {
        const candidate = new URL(`${resolved.href}.ts`);
        await access(candidate);
        return nextResolve(candidate.href, context);
      }
    } catch {
      // Let Node return its normal resolution error for missing imports.
    }
  }
  return nextResolve(specifier, context);
}
