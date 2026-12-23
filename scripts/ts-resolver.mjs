export async function resolve(specifier, context, next) {
  try { return await next(specifier, context); }
  catch (e) {
    if (specifier.startsWith("@/")) {
      const url = new URL("../" + specifier.slice(2), import.meta.url);
      try { return await next(url.href, context); }
      catch { return next(url.href + ".ts", context); }
    }
    if (specifier.startsWith(".") && !/\.\w+$/.test(specifier)) return next(specifier + ".ts", context);
    throw e;
  }
}
