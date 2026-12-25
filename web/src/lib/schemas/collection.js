export function collectionQuery(params, options, key = "status") {
  const page = Number(params.page);
  return {
    page: Number.isInteger(page) && page > 0 && page <= 10000000 ? page : 1,
    ...(typeof params[key] === "string" && options.includes(params[key]) && { [key]: params[key] }),
  };
}
