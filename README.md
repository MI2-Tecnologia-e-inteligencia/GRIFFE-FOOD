# Griffe Food

## Backend Cloudflare preparado

O backend próprio e o D1 exclusivo do Griffe Food estão documentados em [backend/README.md](backend/README.md). Cadastros reais são importados por configuração validada. A interface abaixo continua sendo demonstração local até sua integração com a API autenticada; não há uso do Cube Data MAIN.

Aplicação de checklist de abertura por marca. A primeira versão é uma demonstração com dados fictícios e armazenamento no navegador.

## Executar

Com Node.js 20 ou superior, execute `npm start` e abra http://localhost:3000. Para validar as regras, execute `npm test`. A aplicação não requer instalação de dependências.

## Escopo

- Checklist por marca com responsável, horário e classificação das pendências.
- Painel diário com retenção de abertura quando há item crítico pendente.
- Sinais operacionais, estimativa de risco e hipóteses explicáveis a partir do histórico de checagens.
- WhatsApp automático, usuários e armazenamento compartilhado são etapas de integração. A demonstração não envia mensagens.

Este repositório contém a camada pública. Use dados fictícios em exemplos, testes e capturas. Mantenha credenciais e dados operacionais reais fora do controle de versão.
