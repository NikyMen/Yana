import handler from "../../api/datos.js";
import { adaptar } from "../lib/adaptador.mjs";

export default (request) => adaptar(handler, request);

export const config = { path: "/api/datos" };
