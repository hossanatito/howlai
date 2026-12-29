import { registerMp3Encoder } from "@mediabunny/mp3-encoder";
import { serveRpc } from "../rpc";
import { createMp3Handlers, type Mp3Api } from "./mp3-api";

registerMp3Encoder();
serveRpc<Mp3Api>(self, createMp3Handlers());
