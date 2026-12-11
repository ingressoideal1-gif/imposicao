import {
  consultarCotacaoFreteVibe,
  type ResultadoCotacaoVibe,
} from "../_compartilhado/cotacao_frete_vibe.ts";
import { atenderFreteVibe } from "../_compartilhado/frete_vibe_http.ts";

export function atenderCotacaoFreteVibe(
  req: Request,
  consultar: (entrada: unknown) => Promise<ResultadoCotacaoVibe> =
    consultarCotacaoFreteVibe,
): Promise<Response> {
  return atenderFreteVibe(
    req,
    consultar,
    "A cotação de frete está indisponível no momento.",
  );
}
