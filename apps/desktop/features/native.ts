export const read = <T>(json: string): T => {
  const result = JSON.parse(json);
  if (result.error) throw new Error(result.error);
  return result.value;
};
export const reason = (error: unknown) => (error instanceof Error ? error.message : String(error));
