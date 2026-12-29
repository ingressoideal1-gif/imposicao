"""Executa as mesmas regressoes nos dois canais antes de compilar/publicar."""
from pathlib import Path
import os
import subprocess
import sys
import argparse
import json
import time
from entrega_impacto import impacto_testes, plano

ROOT = Path(__file__).resolve().parents[1]
TESTES = [
    'test_download_atualizacao.py',
    'test_compatibilidade_motor.py', 'test_texto_banco.py', 'test_modos_impressao.py',
    'test_escala_da_arte.py', 'test_engine_capas_camarote.py',
    'test_intervalo_atualizacao.py',
    'test_historico_impressao.py',
    'test_perfil_oficial.py','test_transicao_piloto.py','test_atualizador_oficial.py','test_publicar_pacote_oficial.py','test_auditoria_transicao_piloto.py','test_manifesto_oficial.py','test_controle_producao.py',
    'test_instalador_piloto.py',
    'test_gestao_estacoes.py', 'test_gdi_id_spool.py', 'test_temp_manager.py', 'test_newprod_mei.py', 'test_newprod_legados.py',
    'test_hotfolder_dialogo.py','test_motor_piloto.py',
    'test_canais_newprod.py','test_seguranca_estacao.py','test_integridade_impressao.py',
    'test_numeracao_compatibilidade.py',
    'test_engine_pdf_mesclar.py','test_engine_modelos_somados.py','test_engine_banco_nunca_vira_sequencial.py',
    'test_teatro_banco.py','test_teatro_snapshot.py','test_mapa_conferencia_newprod.py','test_painel_estacao.py',
    'test_pacotes_locais.py','test_preparacao_local.py','test_antecipacao_local.py',
    'test_coleta_autonoma.py','test_coleta_telemetria.py','test_conferencia_piloto.py','test_auditoria_piloto.py',
    'test_diario_local.py','test_catalogo_revisoes.py','test_pacotes_api.py','test_selecao_piloto.py','test_revisao_pedido_piloto.py',
    'test_copia_local_recuperacao.py',
    'test_abertura_persistida.py','test_conferencia_sem_arte_base.py','test_estatisticas_piloto.py','test_pacote_motor_local.py','test_recursos_motor_local.py']
TESTES += ['test_engine_fonte_celulas_alternadas.py', 'test_pdf_duplex.py', 'test_pdf_duplex_unico.py', 'test_engine_entrega_por_bloco.py', 'test_engine_refazer_strict_assembly.py', 'test_engine_recorte_celula.py', 'test_multi_artes.py', 'test_multi_artes_capa.py', 'test_verso_individual.py', 'test_montagem_faces_pdf.py', 'test_print_service_escala.py', 'test_print_service_cores.py', 'test_gdi_sem_win32ui.py', 'test_o_javascript_do_frontend_compila.py', 'test_abertura_offline.py', 'test_offline_estacao.py', 'test_fonte_do_sistema_no_papel.py', 'test_print_experimental.py', 'test_impressao_destinos.py', 'test_impressao_plano.py']
TESTES += ['test_capas_montagem_colunas.py', 'test_engine_capa_montagem.py', 'test_pdf_camadas.py']
TESTES += ['test_pdf_rotacao_interna.py', 'test_engine_output_intent.py']
TESTES += ['test_impressao_autonoma.py', 'test_impressao_autonoma_browser.py', 'test_entrega_progressiva.py']
TESTES += ['test_retencao_cache.py', 'test_retencao_fontes.py', 'test_abertura_sem_varredura.py']
HARNESSES = ['estatisticas_piloto_harness.js', 'montagem_harness.js', 'montagem_local_harness.cjs', 'montagem_estacao_harness.cjs', 'historico_impressao_harness.js','gestao_estacoes_harness.js','modelos_pedido_carregamento_harness.js','fidelidade_numeracao_harness.js',
             'prazo_lista_local_harness.js',
             'foto_piloto_harness.js','foto_lib_harness.js',
             'selecao_piloto_harness.js','integridade_impressao_harness.js',
             'token_estacao_harness.js','ticket_condicoes_harness.js',
             'ticket_previas_harness.js','numeracao_compatibilidade_harness.js',
             'mapas_teatro_harness.js','mapas_teatro_browser_harness.js',
             'teatro_snapshot_harness.js','teatro_vertical_modelo_harness.js',
             'gabarito_vinculado_pedido_harness.js', 'status_impressao_rede_harness.js',
             'status_impressao_retorno_harness.js', 'offline_painel_harness.js']

def selecionar(paths=None):
    perfil = plano(paths)['perfil'] if paths is not None else 'completo'
    if perfil == 'completo':
        return TESTES, HARNESSES
    # Os contratos de isolamento, seguranca e painel nunca sao dispensados.
    obrigatorios = ['test_canais_newprod.py', 'test_seguranca_estacao.py',
                    'test_compatibilidade_painel.py', 'test_painel_estacao.py']
    return obrigatorios, HARNESSES if perfil == 'visual' else ['token_estacao_harness.js']


def conferir(canais=('producao','piloto'), paths=None, relatorio=None):
    testes, harnesses = selecionar(paths)
    tempos = []
    def executar(cmd, env, etapa):
        inicio = time.monotonic()
        sucesso = False
        try:
            subprocess.run(cmd, cwd=ROOT, env=env, check=True)
            sucesso = True
        finally:
            tempos.append({'etapa': etapa, 'segundos': round(time.monotonic()-inicio, 3), 'sucesso': sucesso})
            print('TEMPO=' + json.dumps(tempos[-1]), flush=True)
            if relatorio:
                Path(relatorio).parent.mkdir(parents=True, exist_ok=True)
                Path(relatorio).write_text(json.dumps(tempos, indent=2), encoding='utf-8')
    for canal in canais:
        env = dict(os.environ)
        for nome in ('SUPABASE_SERVICE_KEY','SUPABASE_SERVICE_ROLE_KEY','SUPABASE_ACCESS_TOKEN',
                     'ACESSO_AGENTE_SEGREDO','NEWPROD_PILOTO_TOKEN','NEWPROD_PILOTO_LOCAL'):
            env.pop(nome,None)
        env['NEWPROD_CANAL']=canal
        print('CANAL=' + canal,flush=True)
        executar([sys.executable,'-m','pytest','-n','0','-q','--tb=short',
                  *('tests/'+n for n in testes)], env, canal + '/pytest')
        for nome in harnesses:
            executar(['node','tests/'+nome], env, canal + '/' + nome)

if __name__=='__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('canal', nargs='?', choices=['producao', 'piloto', 'oficial'])
    parser.add_argument('--base')
    parser.add_argument('--relatorio')
    args = parser.parse_args()
    paths = impacto_testes(ROOT, args.base) if args.base else None
    print(json.dumps(plano(paths) if paths is not None else {'perfil': 'completo'}), flush=True)
    conferir((args.canal,) if args.canal else ('producao','piloto'), paths, args.relatorio)
