// PostgREST limita cada resposta (max_rows = 1000): pagina até trazer tudo.
// deno-lint-ignore no-explicit-any
export async function fetchAll<T>(build: (from: number, to: number) => PromiseLike<{ data: any; error: any }>, page = 1000): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += page) {
    const { data, error } = await build(from, from + page - 1);
    if (error) throw new Error(error.message ?? String(error));
    const rows = (data ?? []) as T[];
    out.push(...rows);
    if (rows.length < page) break;
  }
  return out;
}
