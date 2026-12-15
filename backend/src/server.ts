import app from "./app.js";
import { env } from "./config/env.js";

app.listen(env.port, () => {
  console.log(`ModelMesh running on port ${env.port}`);
  console.log(`Environment: ${env.nodeEnv}`);
});