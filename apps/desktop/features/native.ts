import { nativeMessage } from "./i18n";

export {read} from "../../shared/library";
export const reason = (error: unknown) => nativeMessage(error instanceof Error ? error.message : String(error));
