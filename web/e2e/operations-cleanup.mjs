// The fixture server creates the operations court even for a single selected spec.
export default async function cleanupOperations() {
  const response = await fetch("http://127.0.0.1:5501/api/v1/__test/operations/cleanup", { method: "POST" });
  if (!response.ok) throw new Error("Operations fixture cleanup failed with status " + response.status);
}
