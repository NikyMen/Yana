import handler from "../../api/subir.js";
import { adaptar } from "../lib/adaptador.mjs";

export default (request) => adaptar(handler, request);

export const config = { path: "/api/subir" };
