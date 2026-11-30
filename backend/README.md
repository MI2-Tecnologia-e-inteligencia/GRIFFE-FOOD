# Assistente de abertura

O Worker consulta o D1 e é a fonte das respostas. O ciclo periódico roda independentemente dos modelos. A rota interna de demonstração POST /api/agent/ask aceita o campo JSON question e usa as mesmas credenciais do Worker. Para perguntas reconhecidas, a resposta é calculada localmente. Em consultas ambíguas do vocabulário admitido, Gemini Flash-Lite pode classificar o período, com Workers AI como fallback. A saída do modelo é restrita a 0, 1 ou 2 e nunca executa ações.

## Autorização do ambiente

O binding de serviço `SECURITY_POLICY` recebe, por POST em `/authorize`, o JSON `{ action, brandId, requestId }` e retorna `{ allowed: true }` para autorizar. O adapter usa uma interface genérica; o serviço do ambiente precisa implementar ou adaptar esse contrato. Ausência de binding, erro, resposta inválida ou negativa bloqueiam a operação. O token atual identifica a integração de serviço. As ações de leitura de grupo requerem autorização explícita de grupo; uma decisão para gravar ou consultar ausência de uma marca recebe seu ID. O ciclo agendado é autorizado separadamente. Chamadas a modelos requerem autorização geral e individual; uma negativa encerra a cadeia de provedores.

## Configuração e proteção

- GEMINI_API_KEY é segredo do Worker. CHECKLIST_API_TOKEN é uma credencial de serviço e fica exclusivamente no servidor.
- ASSISTANT_DAILY_CALLS habilita consultas aos modelos e limita tentativas por provedor e dia UTC no D1. O padrão é 0. O limite interno não altera a modalidade de cobrança da conta do provedor.
- Os provedores recebem vocabulário operacional controlado. Os registros, nomes de marcas e texto original ficam no Worker. O retorno factual é composto localmente.
- As rotas não devem ser chamadas diretamente pelo navegador com o token de serviço. A demo mantém a persistência local.
- Antes de dados reais, ainda é preciso implementar login e autorização por função e marca, incluindo separação entre consulta e gravação; auditoria e retenção; limites de requisições por usuário; testes de isolamento entre marcas; e HTTPS em ambiente de homologação autenticado.
- A integração do WhatsApp depende de revisão de destinatários, autorização e deduplicação de envio. A fila de alertas existente não realiza envios.

## Gêmeos públicos avaliados

GP-30 pode medir repetição de ocorrências por marca dentro de uma janela definida; a execução precisa de janela e limiar aprovados. GP-36 pode validar cobertura mínima antes de publicar uma estimativa. GP-50 pode governar o ciclo quando houver etapas separadas de validação e entrega. GP-51 pode padronizar mensagens usando campos tipados. Esses contratos são candidatos e ainda não estão incorporados. O veto por item crítico continua sendo uma regra explícita do checklist.
