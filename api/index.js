const { makeApp } = require("../Backend/orbit/index.cjs");
let app;
module.exports = (req, res) => {
  const database = process.env.DATABASE_URL;
  if (!database)
    return res.status(503).json({ error: "GistPin storage is unavailable." });
  app ??= makeApp(undefined, database);
  return app(req, res);
};
