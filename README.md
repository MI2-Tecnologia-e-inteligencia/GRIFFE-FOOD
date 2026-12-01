# Griffe Food

Aplicação de checklist de abertura por marca. A primeira versão guarda os registros no navegador. Sem configuração externa, roda com dados de exemplo fictícios.

## Executar

Com Node.js 20 ou superior, execute `npm start` e abra http://localhost:3000. Para validar as regras, execute `npm test`. A aplicação não requer instalação de dependências.

## Variáveis de ambiente

| Variável | Padrão | Função |
| --- | --- | --- |
| `PORT` | `3000` | Porta do servidor. |
| `HOST` | `127.0.0.1` | Endereço em que o servidor escuta. |
| `BRANDS_CONFIG` | _(não definida)_ | Caminho de um JSON com as marcas, itens e horários reais. Se não definida, usa `config/brands.example.json` (dados fictícios). |

Exemplo: `BRANDS_CONFIG=/caminho/fora/do/repo/brands.json PORT=8080 npm start`.

## Configuração das marcas

Formato do JSON (veja `config/brands.example.json`):

```json
{
  "brands": [
    {
      "id": "a",
      "name": "Marca A",
      "deadline": 600,
      "items": [
        { "label": "Equipamentos prontos", "critical": true }
      ]
    }
  ]
}
```

- `id`: texto não vazio e único entre as marcas.
- `name`: texto não vazio.
- `deadline`: horário limite em minutos do dia, inteiro de 0 a 1439 (600 = 10:00).
- `items`: lista não vazia. Cada item tem `label` (texto não vazio) e `critical` (`true` ou `false`).

A configuração é validada ao subir. Se `BRANDS_CONFIG` estiver definida e o arquivo for inválido ou ilegível, o servidor **não sobe** e escreve no console o campo errado. Ele nunca volta silenciosamente para o exemplo.

O servidor expõe a configuração carregada, somente leitura, em `GET /config.json`; a tela busca as marcas desse endpoint. Com o exemplo, a tela mostra os avisos de dados fictícios. Com configuração externa, esses avisos saem.

**A configuração real fica fora do repositório.** O `.gitignore` ignora `config/*.json`, exceto `config/brands.example.json`. Não versione marcas, itens ou horários reais.

## Escopo

- Checklist por marca com responsável, horário e classificação das pendências.
- Painel diário com retenção de abertura quando há item crítico pendente.
- Sinais operacionais, estimativa de risco e hipóteses explicáveis a partir do histórico de checagens.
- WhatsApp automático, usuários e armazenamento compartilhado são etapas de integração. A aplicação não envia mensagens e os registros ficam no navegador.

Este repositório contém a camada pública. Use dados fictícios em exemplos, testes e capturas. Mantenha credenciais e dados operacionais reais fora do controle de versão.
