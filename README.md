# Rastreabilidade de Rebanho

Histórico do gado por brinco: pesagens e ganho de peso, vacinas e tratamentos com carência e reforço, mudança de pasto, venda e morte. Funciona sem internet e sincroniza entre aparelhos.

![Rebanho](prints/1-rebanho.jpg)

## O que faz
- **Animais por brinco:** sexo, categoria, raça, nascimento, origem (nascido ou comprado), mãe, pasto e peso de entrada.
- **Pesagem** em dois toques pelo botão **Pesar**. O app calcula o ganho por dia (entre as duas últimas pesagens) e o ganho desde a primeira.
- **Vacina e tratamento** com dose, **carência** em dias e data de **reforço**.
- **Carência:** o app mostra até quando o animal está em carência e **bloqueia o registro de venda** dentro desse prazo.
- **Registro em lote:** vacina, tratamento ou mudança de pasto para todos os animais de um pasto de uma vez.
- **Venda e morte** tiram o animal do rebanho, sem apagar o histórico.
- **Alertas:** em carência, reforço atrasado ou nos próximos 15 dias, sem pesagem há mais de 90 dias e brinco repetido.
- **Perfis:** `dono` e `gerente` fazem tudo e veem valores. `campo` cadastra animais, pesa, vacina, trata, move e registra morte. Não registra venda, não edita, não exclui e não grava valores.
- **Planilhas CSV** do rebanho e do histórico completo.
- **Offline primeiro**, com sincronização por Supabase (opcional).

## Como a situação do animal é calculada
O pasto, o peso atual, a carência e se o animal está vendido ou morto **não ficam gravados no cadastro**: são calculados a partir do histórico de eventos. Por isso corrigir ou excluir um registro errado refaz tudo, e dois aparelhos nunca brigam por um campo "situação".

## Usar só neste aparelho
Abra `index.html` por um servidor estático (por exemplo `python3 -m http.server`) ou publique no GitHub Pages. Sem configurar a nuvem, o app roda no modo local e guarda os dados no navegador.

## Ligar a nuvem (Supabase)
1. Crie um projeto gratuito em supabase.com.
2. Em **SQL Editor**, cole `supabase/schema.sql` e execute.
3. Em **Authentication > Providers > Email**, desligue o cadastro aberto se quiser que só o dono convide pessoas.
4. Em **Project Settings > API**, copie a *Project URL* e a chave *anon* para `js/config.js`:
   ```js
   window.AGRO_CONFIG = { url: "https://SEU-PROJETO.supabase.co", anon: "SUA_CHAVE_ANON" };
   ```
5. No app, **Primeira vez? Criar conta**. A primeira conta vira **dono**.
6. Para convidar um funcionário, crie o usuário em **Authentication > Users** com este *user metadata*:
   ```json
   { "propriedade_id": "ID-DA-PROPRIEDADE", "role": "campo", "nome": "Marcos" }
   ```
   O convidado nunca vira dono. O ID da propriedade está na tabela `propriedades`.

A chave `anon` pode ficar no código. A proteção está nas regras de linha (RLS) do `schema.sql`: cada propriedade só vê os próprios dados, e o perfil campo não consegue gravar venda nem valores.

## Sincronização
Cada registro tem um `id` único. Alterações vão para uma fila e são enviadas em lotes, depois o app baixa o que mudou. Se duas pessoas editarem o mesmo registro, vale a última edição que chegar ao servidor. Exclusões são lógicas (`deleted = true`).

**O brinco repetido não é barrado pelo banco**, de propósito: dois celulares offline podem cadastrar o mesmo brinco. Quando isso acontece, o app avisa em **Alertas > Brinco repetido** para o gestor corrigir.

## Testes
`tests/test_rebanho.py` roda 38 verificações no Chromium (Playwright): ganho de peso, carência bloqueando venda, reforço, registro em lote, venda e morte, alertas, CSV, XSS, login, perfis, offline, sessão expirada, brinco repetido entre aparelhos e bloqueio de venda para o perfil campo no servidor. A parte de nuvem usa `tests/mock_supabase.py`, que imita o Supabase com as mesmas regras.

```
pip install playwright && playwright install chromium
python3 tests/test_rebanho.py
```

O `schema.sql` e as regras por perfil também foram testados em um Postgres 16 local.

## Limites (leia antes de usar)
- **Não foi testado em um Supabase de verdade.** Os testes usaram servidor simulado e Postgres local. Na primeira configuração, confira login, uma pesagem e a sincronização com dois aparelhos.
- **Não é controle oficial.** O app não emite GTA, não se conecta a órgão de defesa sanitária, não substitui o registro de vacinação exigido por lei nem o receituário do veterinário. A carência mostrada vem do que a pessoa digitou: confira sempre na bula.
- O perfil campo não vê valores na tela, mas o servidor ainda entregaria o valor de uma venda a quem pedisse direto na API. Esconder de verdade exige separar os valores em outra tabela.
- Última edição vence em conflito de edição; não há fusão campo a campo.
- O brinco é digitado à mão: o app não lê brinco eletrônico nem código de barras.

## Estrutura
```
index.html  css/  js/ (config.js, data.js, app.js)  sw.js  manifest.webmanifest  icons/
supabase/schema.sql   tests/   prints/
```
