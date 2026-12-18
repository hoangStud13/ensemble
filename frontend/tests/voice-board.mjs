// Isolated in-memory board for the optional LiveKit audio test. Never talks to the Ensemble server:
// a small fake applies ticket changes the way the server does.
import { createServer } from "vite";
import { createInterface } from "node:readline";
const server = await createServer({configFile:false, appType:"custom", logLevel:"silent",
  server:{middlewareMode:true, hmr:false, ws:false, watch:null}, esbuild:{jsx:"automatic"}});
const { execute, lookup } = await server.ssrLoadModule("/src/features/voice/commands.ts");
let project = {id:"test", name:"Test", agents:[{id:"front", name:"Alex", role:"frontend", status:"idle", files:[]}],
  members:[], tickets:[], log:[], questions:[], brain:[], customer:[]};
const board = {
  latest: () => project,
  async createTicket(input) {
    const agent = project.agents.find(a => a.id === input.agentId);
    const n = project.tickets.length + 1;
    project = {...project, tickets:[...project.tickets, {id:"t" + n, key:"TES-" + n, title:input.title,
      description:input.description ?? "", role:agent?.role ?? input.role, priority:input.priority ?? "mittel",
      status:"backlog", createdBy:"user", dependsOn:[], ...(agent ? {assignee:{kind:"agent", id:agent.id}} : {})}]};
    return null;
  },
  async updateTicket(id, {agentId, ...patch}) {
    const agent = project.agents.find(a => a.id === agentId);
    project = {...project, tickets:project.tickets.map(t => t.id !== id ? t : {...t, ...patch,
      ...(agent ? {role:agent.role, assignee:{kind:"agent", id:agent.id}} : agentId === null ? {assignee:undefined} : {})})};
    return null;
  },
};
let selected = "";
for await (const line of createInterface({input:process.stdin})) {
  try {
    const input = JSON.parse(line);
    if (input.action === "lookup") {
      console.log(JSON.stringify(lookup(project,"Tester",selected,input.query)));
      continue;
    }
    const change = await execute(project,"Tester",input,board);
    selected = change.ticketId || selected;
    console.log(JSON.stringify({...change.result, count:project.tickets.length}));
  } catch (error) {
    console.log(JSON.stringify({error:error.message}));
  }
}
await server.close();
