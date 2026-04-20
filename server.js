const http = require("http");
const fs = require("fs");
const path = require("path");

const port = 8123;
const root = __dirname;

const mime = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8"
};

const server = http.createServer((req, res) => {
  const urlPath = req.url === "/" ? "/index.html" : req.url.split("?")[0];
  const filePath = path.join(root, decodeURIComponent(urlPath));

  fs.readFile(filePath, (error, data) => {
    if (error) {
      res.statusCode = 404;
      res.setHeader("Content-Type", "text/plain; charset=utf-8");
      res.end("not found");
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    res.statusCode = 200;
    res.setHeader("Content-Type", mime[ext] || "text/plain; charset=utf-8");
    res.end(data);
  });
});

server.listen(port, "127.0.0.1", () => {
  console.log(`Security Concept Drill available at http://127.0.0.1:${port}`);
});
