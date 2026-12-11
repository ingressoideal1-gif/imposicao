export const VAR_CHAVE_COTACAO_VIBE = "VIBE_IMPOSITION_FRETE_KEY";
export const VAR_ORIGEM_COTACAO_VIBE = "VIBE_IMPOSITION_FRETE_ORIGEM";

const ROTA_COTACAO = "/api/v1/parceiros/frete/cotar";
const ROTA_APLICACAO = "/api/v1/parceiros/frete/aplicar";
const TEMPO_LIMITE_MS = 32_000;

type EntradaCotacaoVibe = { pedido: number; token: string; cep: string };

type OpcaoCotacaoVibe = {
  transportadora: string;
  servico: string;
  prazo: string;
  valor: number;
  observacao: string | null;
};

type FonteSemCotacao = { fonte: string; motivo: string };

type EscolhaFreteVibe = Pick<OpcaoCotacaoVibe, "transportadora" | "servico">;
type FreteAplicadoVibe = Omit<OpcaoCotacaoVibe, "observacao">;

type DependenciasCotacao = {
  lerAmbiente?: (nome: string) => string | undefined;
  buscar?: (requisicao: Request) => Promise<Response>;
};

const FALHAS = {
  DADOS_INVALIDOS: [
    400,
    "Não foi possível solicitar a cotação. Confira o CEP informado.",
  ],
  NAO_AUTORIZADO: [
    401,
    "A cotação de frete está indisponível no momento. Tente novamente mais tarde.",
  ],
  NAO_ENCONTRADO: [
    404,
    "Não foi possível consultar o pedido. Reabra o link do cliente e tente novamente.",
  ],
  SEM_PESO: [422, "O pedido ainda não tem peso disponível para cotar o frete."],
  RECUSADO: [422, "Confira o CEP informado e tente novamente."],
  LIMITE: [
    429,
    "O limite de consultas foi atingido. Aguarde antes de tentar novamente.",
  ],
  INDISPONIVEL: [
    503,
    "A cotação de frete está indisponível no momento. Tente de novo em alguns minutos.",
  ],
  SEM_OPCOES: [200, "Nenhuma opção de frete foi encontrada para este CEP."],
} as const;

type CodigoFalha = keyof typeof FALHAS;
type FalhaCotacao = {
  status: (typeof FALHAS)[CodigoFalha][0];
  corpo: { ok: false; codigo: CodigoFalha; erro: string; retry_after?: number };
};

export type ResultadoCotacaoVibe =
  | {
    status: 200;
    corpo: {
      ok: true;
      pedido: number;
      cep: string;
      opcoes: OpcaoCotacaoVibe[];
      nao_cotaram: FonteSemCotacao[];
    };
  }
  | FalhaCotacao;

function falha(
  codigo: CodigoFalha,
  erro?: string,
  retryAfter?: number,
): FalhaCotacao {
  const [status, mensagem] = FALHAS[codigo];
  const corpo: FalhaCotacao["corpo"] = {
    ok: false,
    codigo,
    erro: erro || mensagem,
  };
  if (retryAfter !== undefined) corpo.retry_after = retryAfter;
  return { status, corpo };
}

function registro(valor: unknown): valor is Record<string, unknown> {
  return typeof valor === "object" && valor !== null && !Array.isArray(valor);
}

function normalizarEntrada(entrada: unknown): EntradaCotacaoVibe | null {
  if (!registro(entrada)) return null;
  const { numero, token, cep } = entrada;
  if (
    typeof numero !== "string" || !/^[1-9][0-9]{0,14}$/.test(numero) ||
    typeof token !== "string" || !/^\S{6}$/u.test(token) ||
    typeof cep !== "string" || !/^[0-9]{5}-?[0-9]{3}$/.test(cep)
  ) return null;
  return { pedido: Number(numero), token, cep: cep.replace("-", "") };
}

function destinoFreteVibe(origem: string, rota: string): URL | null {
  const url = new URL(origem);
  if (url.protocol !== "https:" || url.href !== `${url.origin}/`) return null;
  return new URL(rota, url);
}

function lerOpcao(valorBruto: unknown): OpcaoCotacaoVibe | null {
  if (!registro(valorBruto)) return null;
  const { transportadora, servico, prazo, valor, observacao } = valorBruto;
  if (
    typeof transportadora !== "string" || !transportadora.trim() ||
    typeof servico !== "string" || !servico.trim() ||
    typeof prazo !== "string" || !prazo.trim() ||
    typeof valor !== "number" || !Number.isFinite(valor) || valor < 0 ||
    (observacao !== null && typeof observacao !== "string")
  ) return null;
  return { transportadora, servico, prazo, valor, observacao };
}

function lerFonteSemCotacao(valor: unknown): FonteSemCotacao | null {
  if (!registro(valor)) return null;
  const { fonte, motivo } = valor;
  if (typeof fonte !== "string" || typeof motivo !== "string") return null;
  return { fonte, motivo };
}

function lerSucesso(
  corpo: unknown,
  entrada: EntradaCotacaoVibe,
): ResultadoCotacaoVibe {
  if (
    !registro(corpo) || corpo.ok !== true || corpo.pedido !== entrada.pedido ||
    corpo.cep !== entrada.cep ||
    !Array.isArray(corpo.opcoes) || !Array.isArray(corpo.nao_cotaram)
  ) return falha("INDISPONIVEL");

  const opcoes = corpo.opcoes.map(lerOpcao);
  const naoCotaram = corpo.nao_cotaram.map(lerFonteSemCotacao);
  if (
    !opcoes.every((opcao) => opcao !== null) ||
    !naoCotaram.every((fonte) => fonte !== null)
  ) {
    return falha("INDISPONIVEL");
  }
  const temFrete = opcoes.some((opcao) =>
    opcao.transportadora.trim().toLowerCase() !== "retira no balcão"
  );
  if (!temFrete) return falha("SEM_OPCOES");

  return {
    status: 200,
    corpo: {
      ok: true,
      pedido: entrada.pedido,
      cep: entrada.cep,
      opcoes,
      nao_cotaram: naoCotaram,
    },
  };
}

function retryAfterSegundos(resposta: Response): number | undefined {
  const valor = resposta.headers.get("Retry-After");
  if (!valor || !/^[0-9]+$/.test(valor)) return undefined;
  const segundos = Number(valor);
  return Number.isSafeInteger(segundos) ? segundos : undefined;
}

function codigoErroVibe(corpo: unknown): unknown {
  return registro(corpo) && corpo.ok === false ? corpo.codigo : null;
}

function mensagemSeguraVibe(
  corpo: unknown,
  token: string,
  chave: string,
): string | undefined {
  const mensagem = registro(corpo) && typeof corpo.erro === "string"
    ? corpo.erro.trim()
    : "";
  if (
    !mensagem || mensagem.length > 300 || mensagem.includes(token) ||
    mensagem.includes(chave)
  ) return undefined;
  const temControle = [...mensagem].some((caractere) => {
    const codigo = caractere.charCodeAt(0);
    return codigo <= 31 || codigo === 127;
  });
  return temControle ? undefined : mensagem;
}

function erroDeEntradaVibe(
  status: 400 | 422,
  corpo: unknown,
  token: string,
  chave: string,
): FalhaCotacao {
  const codigo = codigoErroVibe(corpo);
  if (status === 400) {
    const mensagem = codigo === "DADOS_INVALIDOS"
      ? mensagemSeguraVibe(corpo, token, chave)
      : undefined;
    return falha("DADOS_INVALIDOS", mensagem);
  }
  if (codigo === "SEM_PESO") return falha("SEM_PESO");
  return codigo === "RECUSADO"
    ? falha("RECUSADO", mensagemSeguraVibe(corpo, token, chave))
    : falha("INDISPONIVEL");
}

async function lerErroVibe(
  resposta: Response,
  token: string,
  chave: string,
): Promise<FalhaCotacao> {
  switch (resposta.status) {
    case 401:
      return falha("NAO_AUTORIZADO");
    case 404:
      return falha("NAO_ENCONTRADO");
    case 429:
      return falha("LIMITE", undefined, retryAfterSegundos(resposta));
    case 400:
    case 422:
      return erroDeEntradaVibe(
        resposta.status,
        await resposta.json().catch(() => null),
        token,
        chave,
      );
    default:
      return falha("INDISPONIVEL");
  }
}

async function requisitarFreteVibe(
  rota: string,
  corpo: object,
  deps: DependenciasCotacao,
): Promise<{ resposta: Response; chave: string } | null> {
  const lerAmbiente = deps.lerAmbiente ?? ((nome) => Deno.env.get(nome));
  const origem = lerAmbiente(VAR_ORIGEM_COTACAO_VIBE);
  const chave = lerAmbiente(VAR_CHAVE_COTACAO_VIBE)?.trim();
  const destino = origem ? destinoFreteVibe(origem, rota) : null;
  if (!chave || !destino) return null;

  const buscar = deps.buscar ?? fetch;
  const resposta = await buscar(
    new Request(destino, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-api-key": chave },
      body: JSON.stringify(corpo),
      redirect: "error",
      credentials: "omit",
      cache: "no-store",
      signal: AbortSignal.timeout(TEMPO_LIMITE_MS),
    }),
  );
  return { resposta, chave };
}

/** Consulta somente leitura. A chave do parceiro é usada apenas neste transporte do servidor. */
export async function consultarCotacaoFreteVibe(
  entrada: unknown,
  deps: DependenciasCotacao = {},
): Promise<ResultadoCotacaoVibe> {
  const dados = normalizarEntrada(entrada);
  if (!dados) return falha("DADOS_INVALIDOS");

  try {
    const remoto = await requisitarFreteVibe(ROTA_COTACAO, dados, deps);
    if (!remoto) return falha("INDISPONIVEL");
    const { resposta, chave } = remoto;
    if (resposta.status !== 200) {
      return await lerErroVibe(resposta, dados.token, chave);
    }
    return lerSucesso(await resposta.json(), dados);
  } catch {
    return falha("INDISPONIVEL");
  }
}

const FALHAS_APLICACAO = {
  BLOQUEADO: [409, "Fale com o seu vendedor."],
  OPCAO_INDISPONIVEL: [
    409,
    "A opção escolhida não está mais disponível. Consulte as novas opções.",
  ],
  VALOR_MUDOU: [
    409,
    "O valor do frete mudou. Confira o novo valor antes de continuar.",
  ],
  FRETE_MUDOU: [
    409,
    "O frete do pedido mudou durante a aplicação. Confira os dados antes de tentar novamente.",
  ],
  CEP_DIVERGENTE: [
    409,
    "O CEP retornado pelo Vibe é diferente do endereço escolhido. Fale com o seu vendedor.",
  ],
  SEM_ENDERECO: [
    422,
    "O pedido ainda não tem endereço de entrega com CEP válido.",
  ],
} as const;

type CodigoFalhaAplicacao = keyof typeof FALHAS_APLICACAO;
type FalhaAplicacao = {
  status: (typeof FALHAS_APLICACAO)[CodigoFalhaAplicacao][0];
  corpo: {
    ok: false;
    codigo: CodigoFalhaAplicacao;
    erro: string;
    opcoes?: OpcaoCotacaoVibe[];
    valor?: number;
  };
};

export type ResultadoAplicacaoFreteVibe =
  | {
    status: 200;
    corpo: { ok: true; pedido: number; cep: string; frete: FreteAplicadoVibe };
  }
  | FalhaCotacao
  | FalhaAplicacao;

function falhaAplicacao(
  codigo: CodigoFalhaAplicacao,
  extras: Pick<FalhaAplicacao["corpo"], "opcoes" | "valor"> = {},
  mensagem?: string,
): FalhaAplicacao {
  const [status, erro] = FALHAS_APLICACAO[codigo];
  return {
    status,
    corpo: { ok: false, codigo, erro: mensagem ?? erro, ...extras },
  };
}

function escolhaFrete(opcao: unknown): EscolhaFreteVibe | null {
  if (!registro(opcao)) return null;
  const { transportadora, servico } = opcao;
  if (
    typeof transportadora !== "string" || !transportadora.trim() ||
    typeof servico !== "string" || !servico.trim() ||
    transportadora.trim().normalize("NFC").toLowerCase() === "retira no balcão"
  ) return null;
  return { transportadora, servico };
}

function valorFrete(valor: unknown): valor is number {
  return typeof valor === "number" && Number.isFinite(valor) && valor >= 0;
}

function lerAplicacao(
  corpo: unknown,
  dados: EntradaCotacaoVibe,
  opcao: EscolhaFreteVibe,
): ResultadoAplicacaoFreteVibe {
  if (
    !registro(corpo) || corpo.ok !== true || corpo.pedido !== dados.pedido ||
    typeof corpo.cep !== "string" || !/^[0-9]{8}$/.test(corpo.cep) ||
    !registro(corpo.frete)
  ) return falha("INDISPONIVEL");
  const { transportadora, servico, valor, prazo } = corpo.frete;
  if (
    transportadora !== opcao.transportadora || servico !== opcao.servico ||
    !valorFrete(valor) || typeof prazo !== "string" || !prazo.trim()
  ) return falha("INDISPONIVEL");

  // O Vibe aplica ao endereço gravado. Um recibo de outro CEP não autoriza a confirmação.
  if (corpo.cep !== dados.cep) return falhaAplicacao("CEP_DIVERGENTE");
  return {
    status: 200,
    corpo: {
      ok: true,
      pedido: dados.pedido,
      cep: dados.cep,
      frete: { transportadora, servico, valor, prazo },
    },
  };
}

async function lerErroAplicacao(
  resposta: Response,
  token: string,
  chave: string,
): Promise<FalhaCotacao | FalhaAplicacao> {
  if (resposta.status !== 409 && resposta.status !== 422) {
    return await lerErroVibe(resposta, token, chave);
  }
  const corpo: unknown = await resposta.json().catch(() => null);
  const codigo = codigoErroVibe(corpo);
  const mensagem = mensagemSeguraVibe(corpo, token, chave);
  if (resposta.status === 422) {
    return codigo === "SEM_ENDERECO"
      ? falhaAplicacao("SEM_ENDERECO", {}, mensagem)
      : erroDeEntradaVibe(422, corpo, token, chave);
  }
  if (!registro(corpo)) return falha("INDISPONIVEL");
  switch (codigo) {
    case "BLOQUEADO":
      return falhaAplicacao("BLOQUEADO");
    case "FRETE_MUDOU":
      return falhaAplicacao("FRETE_MUDOU", {}, mensagem);
    case "VALOR_MUDOU":
      return valorFrete(corpo.valor)
        ? falhaAplicacao("VALOR_MUDOU", { valor: corpo.valor }, mensagem)
        : falha("INDISPONIVEL");
    case "OPCAO_INDISPONIVEL": {
      if (!Array.isArray(corpo.opcoes)) return falha("INDISPONIVEL");
      const opcoes = corpo.opcoes.map(lerOpcao).filter(
        (opcao): opcao is OpcaoCotacaoVibe =>
          opcao !== null && escolhaFrete(opcao) !== null,
      );
      return falhaAplicacao("OPCAO_INDISPONIVEL", { opcoes }, mensagem);
    }
    default:
      return falha("INDISPONIVEL");
  }
}

/** Solicita ao Vibe a aplicação no endereço que já está gravado no pedido. */
export async function aplicarFreteVibe(
  entrada: unknown,
  deps: DependenciasCotacao = {},
): Promise<ResultadoAplicacaoFreteVibe> {
  const dados = normalizarEntrada(entrada);
  const opcao = escolhaFrete(registro(entrada) ? entrada.opcao : null);
  if (!dados || !opcao) {
    return falha("DADOS_INVALIDOS", "Confira o CEP e a opção de frete.");
  }

  try {
    const remoto = await requisitarFreteVibe(
      ROTA_APLICACAO,
      { pedido: dados.pedido, token: dados.token, opcao },
      deps,
    );
    if (!remoto) return falha("INDISPONIVEL");
    const { resposta, chave } = remoto;
    if (resposta.status !== 200) {
      return await lerErroAplicacao(resposta, dados.token, chave);
    }
    return lerAplicacao(await resposta.json(), dados, opcao);
  } catch {
    return falha("INDISPONIVEL");
  }
}
