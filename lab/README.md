# Laboratório simulado (simlab)

Ambiente local, sem Docker e sem infraestrutura externa, para exercitar o
CyclOps de ponta a ponta: planejador (heurístico ou LLM), missão, workers,
orquestração, correlação no SIEM, cobertura e lacunas.

O `simlab` é um servidor Go em memória que fala exatamente os dois contratos
que o CyclOps usa:

- **OpenAEV simulado** (`:18080`): contratos de injector, endpoints canário,
  criação/launch/status de atomic testings, registro de collector e
  expectations (`LOGGING` respondidas pelo CyclOps).
- **FortiSIEM simulado** (`:18081`): fluxo assíncrono XML
  `eventQuery -> progress -> events`, com Basic Auth, filtro por host, janela
  temporal e event IDs.

Nada é executado em nenhum host: ao receber o `launch`, o simulador conclui o
atomic testing após ~0,75s e grava eventos sintéticos no "SIEM" conforme o
perfil fixo de cada inject. Eventos de ruído anteriores a qualquer campanha
são semeados para provar que o correlator só conta o que cai em
`[T0, T0+janela]`.

> **Limites:** o lab valida o fluxo do CyclOps, não a qualidade de regras ou
> parsers reais de um SIEM/EDR. No cliente FortiSIEM atual o inventário de
> regras não é suportado (`GetRuleInventory` retorna `ErrNotSupported`), então
> o analisador classifica apenas `telemetry_gap`; regras Sigma só são geradas
> para lacunas de regra (`rule_gap`/`rule_silent`/`tuning_gap`), que dependem
> desse inventário. O lab não cria Sigma a partir de `telemetry_gap` (por
> design).

## Subir e usar

Pré-requisitos: Go, `psql`, `curl` e um PostgreSQL local já em execução e
acessível com o seu usuário (ex.: Homebrew `postgresql@17`). O script cria o
banco `cyclops_lab` se não existir; ele não inicia nem encerra o servidor
PostgreSQL.

```bash
make build-web                     # exporta a UI estática para embutir no binário Go
make lab-up                        # equivale a ./lab/up.sh; abre http://127.0.0.1:8080
python3 lab/demo.py                # missão real de 3 passos (catálogo aprovado)
python3 lab/demo.py --autonomous --host canary-linux-01 --steps 4 --generated 2
                                   # missão autônoma: o LLM cria/autoaprova/executa injects
make lab-down                      # encerra simlab + CyclOps (mantém o banco)
```

O frontend não roda como servidor Next.js de desenvolvimento: `make build-web`
gera os arquivos estáticos e o binário Go os serve pela UI embutida. Repita
`make build-web` após alterar o frontend e depois execute `make lab-up` para
recompilar e reiniciar CyclOps. Login padrão: `admin` /
`cyclops-lab-admin-2026`.

### Modo autônomo no lab

O `up.sh` sobe o laboratório com o modo autônomo habilitado por padrão:

- `CYCLOPS_AUTONOMOUS_ENABLED=true`
- `CYCLOPS_AUTONOMOUS_AUTO_APPROVE=true`
- `CYCLOPS_AUTONOMOUS_MAX_GENERATED_INJECTS=5`
- `CYCLOPS_AUTONOMOUS_MAX_SCRIPT_BYTES=16384`
- `CYCLOPS_AUTONOMOUS_MAX_TIMEOUT_SECONDS=120`
- `CYCLOPS_OPENAEV_COMMAND_CONTRACT_ID=a0000000-0000-4000-8000-000000000012`
  (o contrato de comando simulado do `simlab`)

Essas variáveis podem ser sobrescritas no `.env` ou na linha de comando antes de
`./lab/up.sh`. No lab, o `simlab` aceita `inject_content` no atomic testing e gera
eventos determinísticos conforme o interpretador (`bash`/`sh` → `execve`/`open`,
`powershell` → `4104`/`4688`/`1`, `cmd` → `4688`/`1`). `simlab:miss`,
`simlab:partial` e `simlab:fail` no comando forçam o resultado do veredito para
testar o loop de iteração.

O `demo.py --autonomous` cria a missão com `autonomous: true`, imprime os
injects gerados (comando, interpretador, status `approved`/`revoked`) e valida
que, ao terminar ou ser abortada (kill switch = `DELETE /api/v1/missions/{id}`),
os injects gerados ficam com `approved=false` e `revoked=true`. A UI expõe o
toggle **Modo autônomo** em Missões, o script gerado no detalhe da missão e a
lista/filtro de injects de agente em Injects.

O `up.sh` compila `bin/simlab` e `bin/cyclops`, inicia o simulador nas portas
`18080` (OpenAEV) e `18081` (FortiSIEM), e o CyclOps em `:8080` usando o
catálogo `lab/injects.yaml` (janelas de detecção curtas, 8s, e
`CYCLOPS_INGESTION_GRACE_SECONDS=2` para cada campanha levar ~10s).
O simulador fica vinculado a loopback; o servidor CyclOps escuta em todas as
interfaces, então mantenha a porta 8080 em uma rede confiável.

Variáveis úteis:

| Variável | Padrão | Uso |
|---|---|---|
| `CYCLOPS_LAB_PORT` | `8080` | porta do CyclOps |
| `CYCLOPS_LAB_OPENAEV_PORT` | `18080` | porta do OpenAEV simulado |
| `CYCLOPS_LAB_SIEM_PORT` | `18081` | porta do FortiSIEM simulado |
| `CYCLOPS_LAB_DB_URL` | `postgres://$(whoami)@localhost:5432/cyclops_lab?sslmode=disable` | banco do lab |
| `CYCLOPS_LAB_ADMIN_PASSWORD` | `cyclops-lab-admin-2026` | senha inicial do admin |
| `CYCLOPS_LAB_OPENAEV_TOKEN` | `lab-openaev-token` | token Bearer do OpenAEV simulado |

O `up.sh` lê o `.env` (se existir) apenas para preservar `CYCLOPS_LLM_*`: se
houver um LLM configurado, o planejador do lab é `llm:default`; sem `.env`/LLM,
usa o planejador heurístico. A configuração de LLM também pode ser trocada em
**Configurações → Planejador LLM** (admin).

Credenciais do simulador (para chamadas manuais): OpenAEV `Bearer
lab-openaev-token`; FortiSIEM Basic `lab:lab`.

### Perfil de detecção simulado

Mesmos 11 injects do catálogo principal (`lab/injects.yaml`):

| Veredito esperado | Injects |
|---|---|
| `detected` | `psh-encodedcmd`, `win-whoami`, `win-system-info`, `linux-local-accounts`, `linux-shadow-read` |
| `partial` | `proc-inject-remote` (só `10`), `win-process-list` (só `4688`), `win-runkey` (só `4657`) |
| `miss` | `win-local-accounts`, `win-schtask-create`, `linux-bash-history` |

`partial`/`miss` geram `telemetry_gap` com os event IDs faltantes. Os eventos
gerados carregam o marcador de implant (`oaev-implant-<atomic_testing_id>-agent-`)
na mensagem bruta; para exigir o marcador em eventos de linhagem, suba o lab
com `CYCLOPS_MARKER_REQUIRED_EVENT_IDS=1,4688`.

### API de controle do simulador

Sem autenticação, apenas no OpenAEV simulado (vincule-o só a loopback):

```bash
curl -sS http://127.0.0.1:18080/__lab/state | python3 -m json.tool
# state mostra contratos, hosts, perfil, atomics, expectations e eventos.

curl -sS -X POST http://127.0.0.1:18080/__lab/reset    # limpa atomics/eventos/expectations

# injeta um evento manual (útil para testar modo measure ou cenários próprios):
curl -sS -X POST http://127.0.0.1:18080/__lab/events \
  -H 'Content-Type: application/json' \
  -d '{"host":"canary-01","event_id":"4688","timestamp":"2026-01-02T03:04:05Z","raw":"manual"}'
```

O estado do `simlab` é em memória: reiniciar o `simlab` zera eventos/atomics e
semeia novamente o ruído ambiente. O banco `cyclops_lab` permanece entre execuções.

### Missões manuais

Pela UI (`http://127.0.0.1:8080`) ou pela API (veja os exemplos do
[README principal](../README.md#api-e-uso-rápido)). O `lab/up.sh` configura
`CYCLOPS_APPROVAL_REQUIRE_FOR=high`, então os injects `low`/`medium` do lab
rodam sem esperar aprovação humana (o catálogo real continua exigindo
`medium`/`high` por padrão). Para exercitar o gate de aprovação, suba com
`CYCLOPS_APPROVAL_REQUIRE_FOR=medium,high` e use um segundo usuário com papel
`reviewer` (o próprio solicitante não pode aprovar).

Para o modo `measure`, o orquestrador consulta uma janela já fechada
(`agora - janela - margem`, margem padrão = grace + 2 min). Ajuste
`CYCLOPS_MEASURE_MARGIN_SECONDS` para algo curto se quiser semear eventos com
`/__lab/events` e medir em seguida.

## E labs públicos/reais para testar de verdade?

Não existe um "SIEM público grátis e ilimitado" para apontar o CyclOps; os
projetos abertos úteis para um lab real são:

- **Splunk Attack Range** (`splunk/attack_range`): sobe Windows/Linux + Splunk
  local (Docker) ou em nuvem, integrado ao Atomic Red Team. É o mais próximo de
  um lab de ponta a ponta com SIEM de verdade.
- **DetectionLab** (`clong/DetectionLab`): Terraform + VirtualBox/VMware/AWS
  com Active Directory, Windows, Sysmon, Splunk/ELK, Zeek e Suricata (projeto
  sem releases recentes, mas ainda referência).
- **Atomic Red Team** (`redcanaryco/atomic-red-team`): biblioteca de testes
  atômicos mapeados ao ATT&CK para rodar nos hosts do seu lab; combinaria com
  Security Onion, Wazuh ou ELK.
- **Security Onion** (`Security-Onion-Solutions/securityonion`): distro
  open-source de NSM/SIEM (Elastic + Zeek + Suricata + detecções) para rodar em
  VM/rede própria; Wazuh e Elastic Security também são opções gratuitas.
- **OTRF Security Datasets** (`OTRF/Security-Datasets`) e **EVTX-ATTACK-SAMPLES**
  (`SBousseaden/EVTX-ATTACK-SAMPLES`): telemetria real de ataques simulados
  para replay/validação offline de detecção, sem precisar montar VMs.
- **MITRE Caldera** (`mitre/caldera`): emulação automatizada de adversário
  para gerar atividade real no lab; **Stratus Red Team** para cenários cloud.
- Plataformas de treinamento com datasets/labs de SOC (alguns gratuitos):
  Splunk BOTS, CyberDefenders, LetsDefend, Blue Team Labs Online, TryHackMe.

Nenhum deles fala a API do FortiSIEM/OpenAEV diretamente — para usar com o
CyclOps seria preciso adaptar o cliente (ex.: FortiSIEM real ou um adaptador
para Wazuh/Elastic/Splunk) e um executor de injects compatível com OpenAEV. O
`simlab` cobre essa lacuna para desenvolver e testar o fluxo do CyclOps sem
depender dessas integrações.
