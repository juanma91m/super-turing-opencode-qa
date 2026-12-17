import { Plugin } from "@opencode/plugin"
import { id, register } from "./local_qa_access.mjs"
export default Plugin.define({ id, setup: register })
