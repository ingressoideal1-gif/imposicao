import { atenderAplicacaoFreteVibe } from "./handler.ts";

Deno.serve((req) => atenderAplicacaoFreteVibe(req));
