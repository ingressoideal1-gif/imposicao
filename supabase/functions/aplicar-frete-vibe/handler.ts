import {
  aplicarFreteVibe,
  type ResultadoAplicacaoFreteVibe,
} from "../_compartilhado/cotacao_frete_vibe.ts";
import { atenderFreteVibe } from "../_compartilhado/frete_vibe_http.ts";

export function atenderAplicacaoFreteVibe(
  req: Request,
  aplicar: (entrada: unknown) => Promise<ResultadoAplicacaoFreteVibe> =
    aplicarFreteVibe,
): Promise<Response> {
  return atenderFreteVibe(
    req,
    aplicar,
    "A aplicação do frete está indisponível no momento.",
  );
}
