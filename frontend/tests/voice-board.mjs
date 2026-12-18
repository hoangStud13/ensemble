// Isolated in-memory board for the optional LiveKit audio test. Never loads browser storage.
import { createServer } from "vite";
import { createInterface } from "node:readline";
const server = await createServer({configFile:false, appType:"custom", logLevel:"silent",
  server:{middlewareMode:true, hmr:false, watch:null}, esbuild:{jsx:"automatic"}});
const { execute, lookup } = await server.ssrLoadModule("/src/features/voice/commands.ts");
let project = {name:"Test", agents:[{id:"front", name:"Alex", role:"frontend", status:"idle"}],
  members:[], tickets:[], log:[], questions:[]};
let selected = "";
for await (const line of createInterface({input:process.stdin})) {
  try {
    const input = JSON.parse(line);
    if (input.action === "lookup") {
      console.log(JSON.stringify(lookup(project,"Tester",selected,input.query)));
      continue;
    }
    const change = execute(project,"Tester",input);
    project = change.next;
    selected = change.ticketId;
    console.log(JSON.stringify({...change.result, count:project.tickets.length}));
  } catch (error) {
    console.log(JSON.stringify({error:error.message}));
  }
}
await server.close();
