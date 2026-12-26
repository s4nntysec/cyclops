# Agente autônomo de purple team (execução real via ThreatOps / OpenAEV-compatible)

> **Status:** **Fase 1 implementada e validada no simlab/lab** (núcleo autônomo, simlab,
> UI, orçamento, autoaprovação, auditoria e kill switch). **Fases 2 e 3 pendentes**:
> integração real com o ThreatOps e piloto em canários reais. Veja a seção 11.
> Este documento registra a decisão de evoluir o CyclOps de "planner que escolhe injects
> aprovados" para um **agente autônomo de purple team**, com execução real em canários via
> **ThreatOps** (a ferramenta interna baseada no OpenAEV), e detalha como será a integração
> quando formos trabalhar nela.
>
> Onde algo depende de uma capacidade que o ThreatOps ainda precisa confirmar/expor, está
> marcado como **(a validar no ThreatOps)**.

## 1. Decisões já tomadas

1. **Execução real:** o LLM terá autonomia para criar injects (incluindo comandos/scripts),
   criar e executar campanhas e analisar os resultados. Quem executa nos hosts é o
   **ThreatOps (OpenAEV-compatible)**; o CyclOps não executa comandos localmente.
2. **Escopo:** somente hosts canário explicitamente autorizados (`CYCLOPS_CANARY_HOSTS`).
   Fora deles continua deny-by-default.
3. **Aprovação:** no modo autônomo, injects/comandos gerados pelo LLM são **auto-aprovados**
   para rodar nos canários (com orçamento, timeout, auditoria e kill switch). Fora do modo
   autônomo, as invariantes atuais continuam valendo (catálogo aprovado, four-eyes, gate por
   blast radius).
4. **Integração posterior:** o adaptador para o ThreatOps será definido e implementado em uma
   etapa seguinte; este documento é o contrato-alvo dessa integração.

> **Relação com o `docs/FUSION_PLAN.md`:** o plano de fusão diz que o CyclOps não escreve
> comandos/payloads e que `high` nunca roda de forma autônoma. O modo autônomo aqui descrito
> **altera essas duas invariantes apenas quando o modo estiver explicitamente habilitado e
> somente para hosts da allow-list de canários descartáveis**. Para todo o resto do produto
> (campanhas normais, reteste, missões não-autônomas), as invariantes antigas permanecem.

## 2. Objetivo

Permitir uma missão em que o operador escreve um **objetivo em linguagem natural** (ex.:
"avalie se o SOC detecta as técnicas de persistência e descoberta neste host e proponha o que
faltar") e o agente, usando o LLM:

1. decide o que testar (técnica, host canário da allow-list, executar inject existente ou
   criar um novo);
2. quando não existir um inject adequado no catálogo, **gera um inject novo** com
   comando/script, técnica ATT&CK, eventos esperados, plataforma e janela de detecção;
3. cria a campanha e manda o ThreatOps executar no agente/implant instalado no canário;
4. observa o veredito do SIEM (detectado / parcial / miss / inconclusivo), as lacunas e o
   histórico;
5. itera (ajusta o comando, cria outro inject, repete um teste, para quando o objetivo foi
   coberto ou o orçamento acabou);
6. encerra com um resumo do que foi testado e das lacunas encontradas.

O LLM continua sendo **não confiável** e tudo que impede um comando de sair do escopo é
calculado em código. A diferença é que, no modo autônomo, sair do catálogo fixo deixa de ser
proibido: vira uma ação permitida, validada e auditada.

## 3. Como funciona hoje × o que muda

| Capacidade | Hoje | Modo autônomo (alvo) |
|---|---|---|
| Decisão do próximo passo | LLM escolhe `run` (id de candidato) ou `stop` | LLM pode escolher host da allow-list, rodar inject existente, **criar inject** e rodar, ou parar |
| Conteúdo do inject | Fixo no contrato do ThreatOps; CyclOps não vê nem edita | LLM gera comando/script; ThreatOps recebe o conteúdo via `inject_content` |
| Catálogo | YAML + custom manual que só aponta para contrato existente; criado não-aprovado; four-eyes | Catálogo + `source=agent`, gerado na missão, validado e auto-aprovado no modo autônomo |
| Escrita de comandos/scripts | Proibida por design (`system prompt` e validação) | Permitida no modo autônomo, com validação de schema/limites e autoaprovação só em canários |
| Escolha de host | Fixa na criação da missão | Recomendado: LLM escolhe dentro de `CYCLOPS_CANARY_HOSTS` (mantendo um host por vez) |
| Objetivo (`goal`) | Texto até 500 chars incluído no `State.Goal` | Prompt do operador maior (ex.: até 4000 chars), com regras do sistema separadas |
| Aprovação | Gate humano por blast radius; custom injects exigem segundo aprovador | Autoaprovação explícita no modo autônomo, somente para canários; auditada |
| Execução | `POST /api/atomic-testings` com `inject_content: {}` | `POST /api/atomic-testings` com `inject_content` preenchido (comando, interpretador, timeout, cleanup) |
| Encerramento | Abortar missão cancela intents/campanha local | Também tenta cancelar o atomic testing no ThreatOps **(a validar no ThreatOps)** |
| Kill switch | Abortar missão | Abortar missão + revogar injects gerados + cancelar execuções no ThreatOps |

O que **não muda**:

- o LLM continua sem acesso direto à rede do ThreatOps/SIEM; só o backend fala com eles;
- toda execução real passa pelo orquestrador (claim atômico, um host por vez, escopo,
  governador de ruído, auditoria, orçamento);
- eventos brutos do SIEM, saídas de execução e dados do ThreatOps não viram instruções no
  prompt;
- regras Sigma continuam com revisão humana e nunca são implantadas automaticamente.

## 4. Arquitetura-alvo

```mermaid
flowchart TB
  subgraph OP["Operador"]
    G[Objetivo em linguagem natural<br/>+ orçamento + hosts canário]
  end

  subgraph CORE["CyclOps (cérebro / plano de controle)"]
    L[Loop da missão autônoma]
    P[Planner LLM<br/>tools: create_inject, run, stop]
    V[Validador de inject gerado<br/>schema, limites, escopo, plataforma]
    C[(Catálogo + injects gerados<br/>source=agent, auto-aprovados)]
    B[Orçamento + governador + auditoria]
    O[Orquestrador / intents / workers]
    CO[Correlator + lacunas + Sigma]
  end

  subgraph AD["Adaptador ThreatOps (OpenAEV-compatible)"]
    A[Cliente de execução<br/>contrato de comando + inject_content]
  end

  subgraph EXT["ThreatOps (mãos)"]
    T[API OpenAEV-compatible]
    AG[Agentes/implants nos canários]
  end

  subgraph OBS["Observação"]
    S[(FortiSIEM)]
  end

  G --> L
  L <--> P
  P -->|tool call| V --> C --> O
  O --> A --> T --> AG
  AG -. telemetria .-> S
  O --> CO
  S --> CO
  CO -->|veredito, lacunas, histórico| L
  B -. limites .-> L & V & O
```

### Fluxo de uma missão autônoma

1. Operador cria a missão com `autonomous: true`, objetivo (prompt), host/hosts permitidos e
   orçamento. O backend recusa se `CYCLOPS_AUTONOMOUS_ENABLED` não estiver ligado.
2. O loop monta o `State` (objetivo, hosts canário, plataformas, catálogo existente,
   injects já gerados na missão, histórico de passos, lições, orçamento restante).
3. O LLM chama uma tool:
   - `run_inject` com um `inject_id` existente; ou
   - `create_inject_and_run` com a definição completa do novo inject (técnica, plataforma,
     comando/script, interpretador, eventos esperados, janela, blast radius, timeout,
     cleanup opcional); ou
   - `stop` com o motivo.
4. Para `create_inject_and_run`, o código valida: schema, tamanho, interpretador suportado,
   plataforma, host na allow-list, limites do orçamento e técnica ATT&CK. Passando, grava o
   inject no banco como `source=agent`, auto-aprova (somente no modo autônomo), audita
   `inject_generated`/`inject_auto_approved` e cria um intent normal.
5. O worker/orquestrador cria o atomic testing no ThreatOps com o contrato de comando e
   `inject_content` preenchido, dá launch, aguarda conclusão e correlaciona no SIEM.
6. O veredito/lacunas voltam para o histórico. O LLM decide o próximo passo.
7. Ao parar, esgotar orçamento ou ser abortado, a missão registra o resumo final, fecha os
   intents e (best effort) cancela execuções em andamento no ThreatOps.

## 5. Tools do LLM (proposta)

Hoje existe uma única tool forçada `choose_next_step` com `action: run|stop` e `inject_id`.
No modo autônomo, o planner recebe um conjunto pequeno e fechado de tools (ou uma tool com
`action` discriminando), sempre com validação em código depois:

### `create_inject_and_run`

```json
{
  "action": "create_inject_and_run",
  "rationale": "Não há inject de Run Key no catálogo; vou criar um para validar persistência.",
  "inject": {
    "id": "gen-runkey-01",
    "technique_id": "T1547.001",
    "technique_name": "Registry Run Keys / Startup Folder",
    "tactic": "persistence",
    "description": "Cria valor Run inofensivo e remove em seguida",
    "platform": "windows",
    "interpreter": "powershell",
    "command": "New-ItemProperty -Path 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run' -Name 'CyclOpsLab' -Value 'cmd /c whoami' -Force; Remove-ItemProperty -Path 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run' -Name 'CyclOpsLab' -Force",
    "cleanup_command": "Remove-ItemProperty -Path 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run' -Name 'CyclOpsLab' -ErrorAction SilentlyContinue",
    "expected_event_ids": ["4657", "13"],
    "detection_window_seconds": 30,
    "blast_radius": "medium",
    "timeout_seconds": 30,
    "target_host": "canary-01"
  }
}
```

Regras de validação (código, nunca só prompt):

- `id` gerado pelo código ou validado contra o regex atual do catálogo; sufixo único por missão;
- `technique_id` formato `Txxxx(.xxx)`, `tactic` e `platform` em allow-list;
- `interpreter` em allow-list por plataforma (`bash`, `sh`, `powershell`, `cmd`, `python3`,
  conforme o ThreatOps suportar — **(a validar no ThreatOps)**);
- `command` e `cleanup_command` limitados por tamanho (ex.: 16 KiB cada), sem NUL; script
  guardado para auditoria/reprodução;
- `expected_event_ids` no regex atual; `detection_window_seconds` dentro de faixa (ex.:
  5..600s); `timeout_seconds` <= teto global (ex.: 120s);
- `blast_radius`: o LLM declara, e o código aceita `low|medium|high` **apenas** no modo
  autônomo e com host na allow-list; fora disso continua bloqueado;
- `target_host` precisa estar em `CYCLOPS_CANARY_HOSTS` e ter plataforma compatível (via
  `GET /api/endpoints` do ThreatOps);
- limite de injects gerados por missão (ex.: padrão 5, teto duro 20) e orçamento de tokens;
- `dry_run` valida a definição e mostra o plano, mas não persiste nem chama o ThreatOps.

### `run_inject`

```json
{
  "action": "run_inject",
  "inject_id": "psh-encodedcmd",
  "target_host": "canary-01",
  "rationale": "Cobre execução via PowerShell antes de partir para persistência."
}
```

O `inject_id` precisa estar entre os candidatos calculados pelo código (catálogo aprovado ou
inject gerado nesta missão ainda válido).

### `stop`

```json
{ "action": "stop", "rationale": "Objetivo coberto: execução e persistência medidas; orçamento de passos usado." }
```

### Estado enviado ao LLM

Acrescentar ao `State` atual:

- `goal`: prompt do operador (limite proposto: 4000 chars);
- `allowed_hosts`: hosts da allow-list com plataforma/online (sem IPs/segredos);
- `generated_injects`: resumo dos injects já criados na missão (id, técnica, status,
  último veredito) e, se útil, o script gerado (é saída do próprio LLM; não é dado de fora);
- `execution_contracts`: interpretadores/plataformas suportados pelo ThreatOps (capacidades,
  não credenciais);
- histórico/lições como hoje; nunca stdout/stderr bruto do host nem evento bruto de SIEM
  (quando muito, um resumo estruturado: status, exit code, duração).

## 6. Integração ThreatOps (OpenAEV-compatible)

O CyclOps já fala com o ThreatOps pelo cliente `internal/openaev`:

- `GET /api/injector_contracts`, `GET /api/injector_contracts/{id}`
- `GET /api/endpoints`
- `POST /api/atomic-testings`, `POST /api/atomic-testings/{id}/launch`,
  `GET /api/atomic-testings/{id}`
- `POST /api/collectors`, `GET /api/injects/expectations/{source}`,
  `PUT /api/injects/expectations/{id}`

O que é necessário para o modo autônomo:

### 6.1 Contrato de comando parametrizado (recomendado)

Em vez de criar um contrato novo a cada inject, o ThreatOps disponibiliza um contrato
**vettado e parametrizado** — por exemplo, "CyclOps Autonomous Command" — executado pelo
agente/implant no canário. O contrato declara campos aceitos; o CyclOps só preenche valores
em `inject_content`.

Exemplo de `POST /api/atomic-testings`:

```json
{
  "inject_title": "CyclOps <campaign_id> [autonomous]",
  "inject_description": "Autonomous canary simulation generated by CyclOps mission <mission_id>",
  "inject_injector_contract": "<uuid-do-contrato-de-comando>",
  "inject_content": {
    "interpreter": "bash",
    "command": "id; cat /etc/passwd | head -5",
    "timeout_seconds": 30,
    "cleanup_command": "true"
  },
  "inject_assets": ["<asset_id-do-canario>"],
  "inject_asset_groups": [],
  "inject_teams": [],
  "inject_documents": [],
  "inject_all_teams": false,
  "inject_tags": ["cyclops", "autonomous"]
}
```

Requisitos sobre esse contrato (a validar no ThreatOps):

- descoberta por `GET /api/injector_contracts` + detalhe: label/tipo e schema dos campos
  (`interpreter`, `command`, `timeout_seconds`, `cleanup_command`), plataformas suportadas;
- execução pelo agente/implant no canário, com timeout imposto pelo ThreatOps e cleanup
  executado mesmo em erro (best effort);
- o marcador de implant continua no formato `oaev-implant-<atomic_testing_id>-agent-` para o
  correlator por marcador continuar funcionando;
- `inject_content` é aceito no create do atomic testing (hoje o CyclOps envia `{}`).

Alternativa (se o ThreatOps preferir contrato por inject): expor criação de contrato via API
(`POST /api/injector_contracts`) com payload/validação equivalentes. A opção recomendada é o
contrato parametrizado único, porque reduz superfície de API e facilita auditoria.

### 6.2 Status, resultado e cancelamento

- `GET /api/atomic-testings/{id}` continua devolvendo `inject_status.status_name` com os
  mesmos valores (`QUEUING`, `EXECUTING`, `EXECUTED`, `ERROR` etc.);
- opcional/desejável: `inject_status.exit_code`, `error` (mensagem curta), timestamps de
  início/fim e flag de cleanup; o CyclOps trata ausência desses campos como hoje
  (só `status_name`);
- cancelamento: endpoint para abortar um atomic testing em execução (ex.:
  `POST /api/atomic-testings/{id}/cancel`), usado pelo kill switch/abort da missão
  **(a validar no ThreatOps)**;
- idempotência: aceitar `Idempotency-Key: <campaign_id>` no create (desejável), para evitar
  duplicidade em retry/timeout; sem isso, mantemos a política atual de escrita no máximo uma
  vez e reconciliação manual;
- expectations/collector: sem mudança de contrato; o CyclOps continua respondendo
  `LOGGING` (e opcionalmente `DETECTION`) com o veredito do SIEM.

### 6.3 Aprovação no lado do ThreatOps (importante)

Autoaprovar no CyclOps não basta se o ThreatOps bloquear a execução por falta de aprovação
dele. Opções (a validar):

- tratar os assets marcados como canário/tenant dedicado como auto-aprovados para o token de
  serviço do CyclOps; ou
- endpoint para aprovar/criar atomic testing já aprovado; ou
- o ThreatOps ter um modo "canary/autonomous" explícito por token/tenant.

Se o ThreatOps exigir aprovação humana para executar comandos, o fluxo para na chamada do
ThreatOps e o CyclOps precisa expor isso na UI (campanha/atomic testing aguardando aprovação
no ThreatOps), sem fingir que executou.

### 6.4 Matriz de capacidades

| Capacidade | CyclOps hoje | ThreatOps necessário |
|---|---|---|
| Listar contratos/endpoints | Sim | Já existe (OpenAEV-compatible) |
| Criar atomic testing | Sim, `inject_content: {}` | Aceitar `inject_content` com comando/script |
| Contrato de comando | Não | Contrato parametrizado vetado ou API de criação de contrato |
| Launch e status | Sim | Já existe; opcional exit_code/error |
| Cancelar execução | Não | Endpoint de cancelamento (desejável) |
| Expectations/collector | Sim | Já existe |
| Aprovação de execução | Gate local | Token/tenant/asset canário auto-aprovado ou API de aprovação |
| Marcador do implant | Consulta/atribuição | Manter `oaev-implant-<atomic_testing_id>-agent-` |

## 7. Mudanças de código e dados (quando formos implementar)

### Backend

- `internal/catalog`: novos campos no inject (`Interpreter`, `Command`, `CleanupCommand`,
  `TimeoutSeconds`, `SourceAgent`, `MissionID`, `AutoApproved`) e um caminho explícito
  `AddAutonomous`/validação separada; o catálogo YAML continua sem comandos livres (a não ser
  que se decida depois permitir templates).
- `internal/storage`: migração para persistir injects gerados (reutilizar `catalog_injects`
  com `source='agent'`, `mission_id`, `approved_by='autonomous-mode'`, `auto_approved=true`,
  `revoked_at`, ou tabela nova `generated_injects`); restaurar no boot; listar por missão;
  revogar no aborto/kill switch; `missions` ganha flag/orçamento de modo autônomo se
  necessário.
- `internal/agent/llm.go`: `system prompt` do modo autônomo, tools novas, parsing de
  argumentos, validação de tamanho; `State` estendido.
- `internal/agent/loop.go`: tratar `create_inject_and_run` (validar, persistir, autoaprovar,
  auditar, criar intent), escolha de host da allow-list, novos contadores de orçamento
  (injects gerados, tempo/comando), `stop`, resumo final; `dry_run` sem efeitos.
- `internal/orchestrator`: no modo autônomo, aceitar inject `source=agent` autoaprovado dentro
  do escopo canário; manter claim atômico, um host por vez, governador, auditoria; gravar
  `approved_by`/motivo da autoaprovação no audit.
- `internal/openaev` (ou novo `internal/threatops`): resolver contrato de comando por
  label/ID configurado, validar schema de campos, `FireInject` com `inject_content`
  preenchido, parsear status/exit code, cancelar execução; dry-run continua sem rede.
- `cmd/cyclops/main.go`: wiring de flags/ambiente, restauração dos injects gerados, registro
  do contrato de comando.
- `internal/server/handlers`: `POST /api/v1/missions` aceita `autonomous` (e talvez
  `target_host` opcional/hosts permitidos); valida flag global e papel (operator/admin);
  views de missão/passo incluem `inject` gerado; endpoints de revogar/kill switch; auditoria.

### Frontend (`web/`)

- **Nova missão:** toggle "Modo autônomo (canários)" com aviso explícito; campo Objetivo vira
  textarea maior (prompt); seleção de host ou "qualquer canário da allow-list"; orçamento
  incluindo injects gerados; confirmação reforçada.
- **Detalhe da missão:** passos com ação `create_inject` mostrando técnica, plataforma,
  interpretador, comando/script (colapsável), blast radius, status de autoaprovação e
  rationale; botão **Abortar / Kill switch**.
- **Injects:** badge `agente` + `auto-aprovado`, filtro por missão, botão revogar/remover;
  comandos gerados visíveis para revisão humana posterior (promoção para o catálogo manual).
- **Configurações:** status do modo autônomo (habilitado/desabilitado), contrato de comando
  detectado no ThreatOps, capacidades/interpretadores suportados; nunca exibir tokens.

### Configuração (proposta)

| Variável | Padrão | Efeito |
|---|---|---|
| `CYCLOPS_AUTONOMOUS_ENABLED` | `false` | Habilita missões autônomas; sem isso a API recusa `autonomous: true` |
| `CYCLOPS_AUTONOMOUS_AUTO_APPROVE` | `false` | Permite autoaprovação de injects gerados **em canários**; exige `ENABLED=true` |
| `CYCLOPS_AUTONOMOUS_MAX_GENERATED_INJECTS` | `5` | Teto de injects gerados por missão (teto duro ex.: 20) |
| `CYCLOPS_AUTONOMOUS_MAX_SCRIPT_BYTES` | `16384` | Tamanho máximo de comando/cleanup |
| `CYCLOPS_AUTONOMOUS_MAX_TIMEOUT_SECONDS` | `120` | Teto de timeout de execução por inject |
| `CYCLOPS_OPENAEV_COMMAND_CONTRACT_ID` | vazio | UUID do contrato de comando no ThreatOps (se vazio, descobre por label/tipo — a definir) |

Os tetos por missão continuam vindo do orçamento (`max_steps`, `max_tokens`, `max_cost_usd`,
`max_consecutive_failures`, `max_blast_radius` etc.), com os limites duros do código.

## 8. Segurança, confiança e operação

O modo autônomo aumenta muito o poder do LLM. Premissas que precisam ser verdadeiras para
ligar isso em qualquer ambiente:

1. **Canários descartáveis e isolados.** Os hosts em `CYCLOPS_CANARY_HOSTS` não podem ter
   credenciais de produção, dados reais sensíveis, acesso à rede interna crítica ou
   capacidade de movimento lateral. Ideal: snapshots/rollback, rede isolada, agente do
   ThreatOps com usuário de baixo privilégio.
2. **Autoaprovação é opt-in e limitada.** Só vale com as duas flags ligadas e somente para
   hosts da allow-list; todo `inject_generated`, `inject_auto_approved`, `campaign_*`,
   `execute` e `stop` é auditado com missão, ator, técnica, host e hash/prévia do script.
3. **Kill switch.** Abortar a missão ou um botão de emergência: encerra o loop, cancela
   intents/campanhas, revoga os injects gerados daquela missão e tenta cancelar os atomic
   testings no ThreatOps; uma missão já abortada nunca reexecuta nada após restart.
4. **Orçamento duro e governador.** Passos, tempo, tokens, custo, injects gerados, timeout por
   comando e um host por vez continuam calculados em código; o governador de ruído do SOC
   continua valendo para execuções reais.
5. **Fronteira de dados não confiáveis.** O objetivo do operador é instrução autorizada, mas
   não pode anular validações de código. Saídas do SIEM, metadados do ThreatOps e
   stdout/stderr do host são dados não confiáveis; por padrão o LLM só vê status
   (`EXECUTED/ERROR`), exit code e vereditos calculados — nunca log bruto.
6. **Scripts são código arbitrário.** O CyclOps não tenta "sandboxar" comandos no cliente; a
   contenção é a isolabilidade dos canários, os limites de tempo/tamanho e o ThreatOps impor
   timeout/cleanup. O LLM não recebe credenciais de host; o token do ThreatOps fica no
   backend e pode ser dedicado/somente-canários.
7. **Auditoria e revisão.** Scripts gerados ficam armazenados com a missão para revisão
   humana e possível promoção ao catálogo manual; a UI mostra claramente o que será
   executado. Segredos nunca entram no prompt nem no audit log (redação/sanitização).

## 9. Fases de implementação e critérios de aceite

**Fase 0 — Contrato e alinhamento (este documento).**
- Definir com o ThreatOps: contrato de comando parametrizado, campos de `inject_content`,
  comportamento de aprovação para canários, status/exit code, cancelamento e idempotência.

**Fase 1 — Núcleo autônomo no CyclOps (sem execução real ainda). ✅ concluída (2026-12-26)**
- Tools novas no planner, validação, persistência de injects gerados, autoaprovação atrás das
  flags, orçamento, auditoria, kill switch e UI básica.
- Estender o `simlab` para aceitar um contrato de comando simulado e provar o loop completo
  (LLM cria inject -> autoaprova -> campanha -> veredito -> itera -> para) sem tocar host.
- Aceite: missão autônoma no lab cria pelo menos um inject novo, executa e fecha o ciclo;
  com `CYCLOPS_AUTONOMOUS_ENABLED=false` a API recusa; host fora da allow-list é recusado;
  abortar impede novos passos e revoga os injects gerados.
- Resultado da validação: no lab com LLM real, uma missão autônoma criou 2 injects
  (`linux-file-dir-discovery` e `linux-discovery-command`), autoaprovou, executou pelo
  contrato de comando simulado, recebeu vereditos `miss` e revogou os injects ao terminar;
  um segundo teste abortou a missão com um inject ativo e confirmou missão `aborted` e
  inject revogado (`approved=false`, `revoked=true`).

**Fase 2 — Adaptador ThreatOps real.**
- Implementar no `internal/openaev`/`internal/threatops` o envio de `inject_content`,
  descoberta do contrato de comando, status/exit code e cancelamento; testes de contrato
  contra um servidor ThreatOps compatível.
- Aceite: comando gerado aparece no ThreatOps como atomic testing com o conteúdo correto, é
  executado pelo agente no canário, o status volta para o CyclOps e o veredito/fechamento da
  campanha funciona ponta a ponta.

**Fase 3 — Piloto em canários reais e endurecimento.**
- Validar em canários descartáveis: allow-list, token dedicado, isolamento, telemetria
  chegando ao SIEM, marcador do implant, kill switch, limites, relatório e revisão de scripts.
- Aceite: missão autônoma completa em canário real com trilha de auditoria completa,
  nenhuma execução fora da allow-list e rollback/limpeza validados.

## 10. Pontos em aberto para a integração com o ThreatOps

1. O ThreatOps vai oferecer um **contrato de comando parametrizado** (recomendado) ou
   permitir criar contrato via API? Qual o ID/label/schema dos campos?
2. Como o ThreatOps trata **aprovação** para canários (autoaprovação por token/tenant/asset ou
   endpoint de aprovação)?
3. `GET /api/atomic-testings/{id}` retorna exit code/erro? Existe endpoint de **cancelamento**?
   Aceita `Idempotency-Key`?
4. Quais **interpretadores e plataformas** o agente/implant suporta (bash/sh/PowerShell/cmd/
   python)? Há limite de tamanho de script/timeout no lado do ThreatOps?
5. O marcador `oaev-implant-<atomic_testing_id>-agent-` continua sendo gerado no processo
   filho no ThreatOps?
6. O `inject_content` é aceito no create de atomic testing sem contrato novo? Se sim, qual o
   formato exato?
7. Quem pode criar missões autônomas (operator/admin) e qual o teto padrão de orçamento para
   o primeiro piloto?
8. Injects gerados ficam **mission-scoped** por padrão (sugestão) ou já entram no catálogo
   reutilizável? A promoção para o catálogo deve ser manual após revisão?


## 11. Status da implementação (Fase 1)

Implementado e testado:

- **Dados e catálogo:** migração `000013_autonomous_injects` (`catalog_injects` com
  `source=agent`, `mission_id`, `auto_approved`, `revoked_at`, `interpreter`, `command`,
  `cleanup_command`, `timeout_seconds`; `missions.autonomous`; `mission_steps.action`
  aceitando `create_inject`). `catalog.AddAgent`, `CheckAgent`,
  `RevokeMissionInjects`, `RemoveAgent` e validação separada de comando/interpretador
  (allow-list por plataforma, limites duros de 64 KiB/timeout 600s).
- **Configuração:** `CYCLOPS_AUTONOMOUS_ENABLED`, `CYCLOPS_AUTONOMOUS_AUTO_APPROVE`,
  `CYCLOPS_AUTONOMOUS_MAX_GENERATED_INJECTS`, `CYCLOPS_AUTONOMOUS_MAX_SCRIPT_BYTES`,
  `CYCLOPS_AUTONOMOUS_MAX_TIMEOUT_SECONDS` e `CYCLOPS_OPENAEV_COMMAND_CONTRACT_ID`
  (UUID obrigatório para gerar inject; sem ele a geração é recusada em código).
- **Agente/LLM:** tool única forçada `choose_next_step` com `action` =
  `run_inject`/`create_inject_and_run`/`stop`, prompt autônomo separado, `State` com
  `allowed_hosts` (com plataforma), `generated_injects`, `execution_contracts`, limites e
  orçamento restante; tool sem modo autônomo continua exatamente como antes. Toda validação
  de schema, técnica/tática, plataforma, interpretador, host (allow-list), tamanho,
  timeout, blast radius e orçamento é feita em código; decisões inválidas são rejeitadas,
  auditadas e contam para falhas consecutivas. `dry_run` valida/audita sem persistir,
  criar intent ou contatar o OpenAEV.
- **Persistência e autoaprovação:** injects gerados são gravados no catálogo em memória e
  no banco com `created_by=agent:<mission>` e `approved_by=autonomous-mode` (distinto do
  criador, satisfazendo os CHECKs); falha no banco faz rollback do catálogo. A aprovação
  autônoma é revogada no fim, aborto, restart órfão e no boot
  (`RevokeAllAgentInjects`); os registros permanecem para revisão humana.
- **Orquestrador/OpenAEV/simlab:** `FireInject` envia `inject_content`
  (`interpreter`, `command`, `timeout_seconds`, `cleanup_command`); o orquestrador reconhece
  apenas injects `source=agent` aprovados por `autonomous-mode` com comando/interpretador/
  timeout válidos, dispensa o gate humano (auditando `auto_approved`/`auto_approver`) e
  mantém claim atômico, escopo, governador e auditoria. Aborto de campanha running tenta
  `CancelAtomic` best-effort. `simlab` aceita o contrato de comando
  `a0000000-0000-4000-8000-000000000012`, gera eventos determinísticos por interpretador
  e implementa cancelamento.
- **API/UI:** `POST /missions` aceita `autonomous` e recusa com flag desligada; detalhe da
  missão inclui `autonomous`, passos `create_inject` com o inject aninhado e lista
  `injects` gerados (comando/cleanup para revisão); catálogo expõe `source`, `mission_id`,
  `auto_approved`, `revoked`, `interpreter`, `command`, `cleanup_command`,
  `timeout_seconds`; revogar/remover inject de agente funciona com RBAC (reviewer revoga,
  admin remove; aprovar é recusado); `GET /catalog?mission_id=` filtra; `/settings` expõe
  o status autônomo sem segredos. UI pt/en: toggle de modo autônomo com aviso, objetivo até
  4000, orçamento de injects gerados, blast alto só no modo autônomo, kill switch,
  visualização de scripts, badges de agente/auto-aprovado/revogado, filtro por missão e
  card de configurações.
- **Lab:** `lab/up.sh` liga as flags autônomas e o contrato simulado; `lab/demo.py
  --autonomous` exercita o ciclo completo.
- **Testes:** `CYCLOPS_TEST_DB_URL=... go test -p 1 ./...` passou (incluindo novos testes de
  autonomia no agente, restore de injects de agente no boot e handlers de RBAC/flag);
  `web`: `tsc --noEmit`, `npm run test:i18n` e `npm run build` passaram.

Ainda pendente (Fases 2/3):

- Integração real com o ThreatOps: contrato de comando real, aprovação de execução no lado
  do ThreatOps, parse de exit code/erro, cancelamento real e idempotência; hoje o envio de
  `inject_content` e `CancelAtomic` segue o contrato OpenAEV-compatible implementado no
  cliente e validado contra o `simlab`.
- Descoberta do contrato por label/tipo quando `CYCLOPS_OPENAEV_COMMAND_CONTRACT_ID` não
  está definido (hoje o UUID explícito é obrigatório).
- Promoção manual de inject gerado para o catálogo reutilizável (hoje o registro aprovado
  expira com a missão e o fluxo de revisão apenas revoga/remove).
- Piloto em canários reais com isolamento, rollback e validação de telemetria/cleanup.
