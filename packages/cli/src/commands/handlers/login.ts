import { Option } from "effect"
import { Commands } from "../commands"
import { Runtime } from "../../framework/runtime"
import { handlePromptErrors } from "../../ui/prompt"
import { login, loginDefaults } from "./auth/login"

// `julie login` runs the existing auth login flow for the Julie integration (`julie`, `identity:julie`)
// unless the user passes a different target or method. `julie auth login ...` keeps working unchanged.
export default Runtime.handler(Commands.commands.login, (input) => {
  const { target, method } = loginDefaults({
    target: Option.getOrUndefined(input.target),
    method: Option.getOrUndefined(input.method),
  })
  return login({ target, method, answer: input.answer }).pipe(handlePromptErrors)
})
