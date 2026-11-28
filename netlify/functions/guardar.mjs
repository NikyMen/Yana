import handler from "../../api/guardar.js";
import { adaptar } from "../lib/adaptador.mjs";

export default (request) => adaptar(handler, request);

export const config = { path: "/api/guardar" };
