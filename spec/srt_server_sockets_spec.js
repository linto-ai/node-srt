const { SRT, AsyncSRT, SRTServer } = require("../index.js");

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const within = (promise, ms) => Promise.race([promise, sleep(ms).then(() => "timeout")]);

async function connectCaller(asyncSrt, port) {
  const socket = await asyncSrt.createSocket(true);
  await asyncSrt.connect(socket, "127.0.0.1", port);
  return socket;
}

function nextConnection(server) {
  return new Promise((resolve) => server.once("connection", resolve));
}

describe("SRTServer on real sockets", () => {
  let server;
  let client;

  beforeEach(() => {
    client = new AsyncSRT();
  });

  afterEach(async () => {
    await server.dispose();
    await client.dispose();
  });

  it("keeps serving after a caller leaves before being accepted", async () => {
    server = await SRTServer.create(14260, "127.0.0.1");
    await server.open();
    const accepted = nextConnection(server);
    const streamer = await connectCaller(client, 14260);
    const connection = await accepted;

    const blockedRead = connection.read(1316);
    await sleep(100);
    const ghost = await connectCaller(client, 14260);
    await sleep(50);
    await client.close(ghost);
    // libsrt drops the broken socket from the listener queue within a second
    await sleep(1500);

    await client.write(streamer, Buffer.alloc(188, 1));
    expect(await within(blockedRead, 1000)).not.toBe("timeout");
    await sleep(300);
    await client.write(streamer, Buffer.alloc(188, 2));
    expect(await within(connection.read(1316), 1000)).not.toBe("timeout");

    const next = nextConnection(server);
    await connectCaller(client, 14260);
    expect(await within(next, 1000)).not.toBe("timeout");
  }, 10000);

  it("hands out connections that block on read until data arrives", async () => {
    server = await SRTServer.create(14261, "127.0.0.1");
    await server.open();
    const accepted = nextConnection(server);
    const caller = await connectCaller(client, 14261);
    const connection = await accepted;

    expect(await server._asyncSrt.getSockOpt(connection.fd, SRT.SRTO_RCVSYN)).toBe(true);
    const read = connection.read(1316);
    await sleep(300);
    await client.write(caller, Buffer.alloc(188, 1));
    const chunk = await within(read, 1000);
    expect(chunk.byteLength).toBe(188);
  }, 10000);
});
