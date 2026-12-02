# Backend Griffe Food

Worker próprio e D1 griffe-food-checklist, exclusivos deste repositório. Não usa Cube Data MAIN, Supabase ou credenciais de outros produtos.

## Estado de preparação — 02/12/2026

- D1 exclusivo: e5544b87-2f19-4088-bb51-c7b1a9bcb0ff.
- Quatro migrations aplicadas no banco novo, registradas em d1_migrations.
- Zero marcas, usuários e checagens; nenhum dado fictício instalado.
- Worker validado com build e runtime local; não publicado nesta preparação.
- workers_dev/previews desativados e nenhuma rota pública configurada.
- Interface atual continua sendo demonstração local. Esta alteração prepara o backend.
- Ciclo agendado, integrações de serviço e chamadas a modelos desativados por padrão.

## Comandos locais

Requer Node.js 24 ou superior; dependências fixadas no lockfile.

~~~sh
npm ci --ignore-scripts
npm test
npm run backend:build
npm run backend:migrate:local
npm run backend:test:runtime
npm run backend:dev
~~~

Todos esses comandos usam banco local. O build é dry-run. O teste de runtime confirma health/schema e recusa leitura/gravação sem autenticação. Não existe deploy automático no CI.

## Preencher quando os dados chegarem

Copie backend/config/setup.example.json para um arquivo privado fora do repositório ou em .local/. O exemplo versionado permanece vazio.

Formato ilustrativo, fictício e não instalado:

~~~json
{
  "version": 1,
  "brands": [{
    "id": "marca-exemplo",
    "name": "Marca fictícia",
    "active": true,
    "items": [{"id": "equipamento", "label": "Equipamento conferido", "critical": true}],
    "schedule": [{"weekday": 3, "deadlineMinute": 600}]
  }],
  "users": [{
    "subject": "subject-verificado-do-access",
    "displayName": "Pessoa fictícia",
    "role": "operator",
    "active": true,
    "brandIds": ["marca-exemplo"]
  }]
}
~~~

- IDs de marcas/itens são estáveis: até 80 caracteres, minúsculas, números, hífen e underscore. Não usar o texto do item como ID.
- critical é uma decisão operacional, não inferida.
- Horário desconhecido: schedule vazio. Sem escala não inventar atraso.
- weekday: 0 domingo até 6 sábado; deadlineMinute: minutos desde 00:00 em America/Sao_Paulo.
- Marcas só são importadas quando têm itens. Até lá, manter brands vazio ou cadastrar apenas marcas completas.
- subject deve ser o sub verificado do Cloudflare Access. Nome digitado no navegador não concede acesso.
- admin/manager: leitura de grupo e registro; viewer: somente leitura; operator: somente suas marcas.
- Mudanças em uma marca configurada exigem aumentar version. O banco rejeita downgrade e alteração sem revisão; snapshots de checagens anteriores são preservados.
- Marcas/usuários omitidos não são apagados ou revogados. Desativar explicitamente com active false e ajustar brandIds.

Prepare e revise SQL sem alterar banco:

~~~sh
node scripts/prepare-backend-config.mjs /caminho/privado/griffe.json .local/setup.local.sql
npx wrangler d1 execute griffe-food-checklist --local --config backend/wrangler.jsonc --file .local/setup.local.sql
~~~

Para aplicar no D1 hospedado, conferir conta, nome e ID exclusivos do Griffe Food e usar execução remota autorizada. Revisar atualizações como conjunto; o gerador valida formato/versões e não decide permissões operacionais. Não aplicar SQL de outros produtos.

## Autenticação

Preparar aplicação Cloudflare Access no ingresso escolhido e preencher ACCESS_TEAM_DOMAIN e ACCESS_AUD do próprio Griffe Food. O Worker valida assinatura RS256, issuer, audience e validade do JWT com jose, consulta usuário ativo no D1 e restringe marcas por função.

O serviço SECURITY_POLICY, se instalado, continua como veto adicional. A autorização básica agora tem implementação própria: identidade verificada e permissões deste D1.

Integrações de serviço opcionais exigem SERVICE_API_ENABLED=true, SERVICE_ALLOWED_ACTIONS com ações explícitas e segredo CHECKLIST_API_TOKEN de pelo menos 32 caracteres. Nunca colocar esse segredo no navegador ou Git. Os padrões false e lista vazia não concedem acesso mesmo que exista um token.

Usar ingresso de mesma origem/proxy autenticado para interface/API. APP_ORIGIN pode fixar a origem permitida de POST; não há CORS irrestrito. Configurar Access, usuários, domínio e rota antes da operação compartilhada.

## API

| Rota | Contrato |
| --- | --- |
| GET /health | 200 somente com schema identificado como Griffe Food. Sem exposição de registros. |
| GET /api/setup | Gestão/serviço autorizado: contagens e WAITING_CONFIGURATION/CONFIGURED. |
| GET /api/brands | Marcas ativas, IDs dos itens e configVersion; operador vê somente suas marcas. |
| POST /api/opening | Todas as respostas, versão e Idempotency-Key. |
| GET /api/opening?brand=ID | Painel de hoje; operador informa marca autorizada, gestão pode consultar grupo. |
| GET /api/agent/missing?days=1&brand=ID | Ausência nos dias anteriores; sem escala não implica atraso. |
| GET /api/agent/alerts | Gestão: alertas ativos de hoje. |
| POST /api/agent/ask | Gestão: consultas conhecidas determinísticas; modelos desativados. |

Registro com Content-Type application/json:

~~~json
{"brandId":"marca-exemplo","configVersion":1,"answers":{"equipamento":"ok"}}
~~~

Idempotency-Key: chave única de 16 a 128 caracteres; UUID aceito. Todos os IDs atuais são obrigatórios, respostas ok/pending. Operador e data vêm da identidade e do relógio do servidor; campo operator do cliente não altera autoria.

201: novo registro. 200/replayed: reenvio idêntico com mesmo ID e sem auditoria duplicada. 409: chave reutilizada com conteúdo diferente ou revisão desatualizada. Checagem e auditoria usam D1 batch transacional; a revisão da marca é revalidada na escrita.

## Alertas, modelos e Estoque Inteligente

Cron a cada 15 minutos, executado apenas com CYCLE_ENABLED=true após configuração dos horários. O ciclo resolve alertas corrigidos, preservando histórico e removendo-os da consulta ativa. Nenhum envio WhatsApp está implementado.

MODEL_CALLS_ENABLED=false e ASSISTANT_DAILY_CALLS=0 bloqueiam inferência. Não foram instaladas chaves Gemini ou realizadas chamadas a modelos.

A avaliação de GP-30/36/50/51 permanece candidata, sem incorporação automática. O preparo não recria o motor ou inventa o schema do Estoque Inteligente: a integração usará seu pacote e contratos existentes. Marcar checklist não gera baixa automática de insumos.

## Referências

- https://developers.cloudflare.com/d1/worker-api/d1-database/
- https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/
- https://developers.cloudflare.com/workers/wrangler/configuration/
