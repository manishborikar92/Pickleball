// Both fixtures are created at server startup, even for a single selected spec.
export default async function cleanupOperations() {
  for (const path of ["cleanup", "operations/cleanup"]) {
    const response = await fetch("http://127.0.0.1:5501/api/v1/__test/" + path, { method: "POST" });
    if (!response.ok) throw new Error("Fixture cleanup failed for " + path + " with status " + response.status);
  }
}
