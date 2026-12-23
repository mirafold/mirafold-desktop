// Test drivers resolve from the test installation, never from the packaged
// application's transitive dependencies. This file is not shipped in the app.
module.exports = {
  WebSocket: require("ws").WebSocket,
  Client: require("@modelcontextprotocol/sdk/client/index.js").Client,
  StdioClientTransport: require("@modelcontextprotocol/sdk/client/stdio.js").StdioClientTransport,
};
