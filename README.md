# 💨 Smoke — Adega & Copão (Vergel do Lago, Maceió)

Site da Smoke (antes Session Beach): cardápio de bebidas com **gelo de sabor**, pedido direto no **WhatsApp**, **bate-papo global** com moderação, **painel admin** e **música eletrônica** tocando no site.

- Feito em **Node.js puro** (nenhuma dependência pra instalar: nada de `npm install`).
- A música é **gerada ao vivo no navegador** (sintetizador Web Audio), então não tem arquivo MP3 nem problema de direito autoral.

---

## ✨ O que tem no site

| Aba | O que faz |
|---|---|
| **Início** | Cenário de praia animado (pôr do sol, mar, jetski, lancha, veleiro, coqueiros), destaques e "como pedir" |
| **Bebidas** | Cardápio por categoria com busca. O cliente escolhe o **gelo de sabor**, quantidade e observação, monta o carrinho e **envia o pedido formatado pro WhatsApp** |
| **Sobre nós** | Texto editável pelo admin |
| **Contato** | WhatsApp, endereço, horário, Instagram e mapa do Google |
| **Bate-papo** | Chat global em tempo real, com **nickname obrigatório** |
| **👑 Admin** | Painel completo (só aparece depois do login) |

### 👑 O que o admin pode fazer

**No cardápio (aba Bebidas):**
- Editar **nome, preço, preço promocional, descrição, categoria, emoji, cor do copão e foto**
- Ajustar **estoque** (botões − / + direto no card)
- **Adicionar** e **remover** produtos, ativar/desativar e marcar como destaque
- Criar, renomear e ordenar **categorias**
- Gerenciar os **sabores de gelo** (nome, cor, valor adicional, estoque)
- Abrir/fechar a loja com um clique
- Editar WhatsApp, endereço, horário, taxa de entrega, pedido mínimo, texto do "Sobre nós" e o aviso da faixa do topo
- Ver os **pedidos** enviados pelo site
- **Backup** (baixar/restaurar tudo em um arquivo)

**No bate-papo:**
- Entra com a **coroa 👑** do lado do nome
- Clicando no nome de alguém: **silenciar** (5 min, 30 min, 2 h ou permanente), **expulsar**, **banir** e **dar poder de moderador 🛡️** (ou tirar)
- Apagar mensagens, **limpar o chat** e mandar **aviso em destaque 📢**
- Moderadores podem silenciar, expulsar, banir e apagar mensagens, mas não podem mexer no admin nem em outros moderadores
- Na aba Admin → Bate-papo: lista de banidos (pra desbanir), silenciados e moderadores

> O ban vale para o navegador e o IP da pessoa.

---

## 🚀 Como subir (GitHub + Render)

### 1. GitHub
Crie um repositório (ex: `smoke-beach`) e envie todos os arquivos desta pasta:
```bash
git init
git add .
git commit -m "Session Beach"
git branch -M main
git remote add origin https://github.com/SEU-USUARIO/smoke-beach.git
git push -u origin main
```

### 2. Render
1. No Render: **New → Web Service** → conecte o repositório.
2. Configure:
   - **Runtime:** Node
   - **Build Command:** `echo ok` (não precisa instalar nada)
   - **Start Command:** `node server.js`
3. Em **Environment**, adicione:
   - `ADMIN_PASSWORD` = **a sua senha de admin** (obrigatório; sem ela o login fica desativado)
   - `SESSION_SECRET` = qualquer texto longo e aleatório
4. **Deploy.** 🎉

> Também dá pra usar **New → Blueprint**: o arquivo `render.yaml` já está pronto.

### 3. ⚠️ IMPORTANTE: salvar os dados no plano Free
No plano **Free** do Render, os arquivos do servidor **são apagados** toda vez que o site reinicia (e ele "dorme" depois de 15 min sem acesso). Ou seja: preço, estoque e produtos que você editar **voltariam ao padrão**.

**Solução grátis: Upstash Redis** (leva 2 minutos):
1. Crie uma conta em **upstash.com** → **Create Database** (Redis, região São Paulo ou a mais próxima, plano Free).
2. Na página do banco, em **REST API**, copie `UPSTASH_REDIS_REST_URL` e `UPSTASH_REDIS_REST_TOKEN`.
3. Cole as duas no **Environment** do Render e salve.

Pronto: tudo que o admin editar fica salvo pra sempre. Para confirmar, acesse `seusite.onrender.com/api/health`: deve aparecer `"storage":"upstash"`.

> Alternativa: plano pago do Render com **Disk** montado e a variável `DATA_DIR` apontando pra ele.

---

## ⚙️ Primeira configuração (depois de subir)
1. Acesse o site → clique na **👑** no rodapé (ou vá em `/#admin`) → digite a senha.
2. Aba **🏝️ Loja**: coloque o **WhatsApp real** (só números, com 55 + DDD, ex: `5582999999999`), endereço, bairro, cidade, horário e Instagram.
3. Aba **🥤 Bebidas**: ajuste preços e estoque, remova o que não vende e adicione os seus produtos.
4. Aba **🧊 Gelos**: deixe só os sabores que você tem.

**Fotos dos produtos:** por padrão cada bebida aparece como um copão ilustrado na cor do drink. Para usar foto real, coloque o link de uma imagem no campo "Foto" do produto (ou salve a imagem em `public/img/` e use `/img/nome.jpg`).

---

## 💻 Rodar no computador
Precisa de Node.js 18+.
```bash
ADMIN_PASSWORD=minhasenha node server.js
```
Abra `http://localhost:3000`. (No Windows PowerShell: `$env:ADMIN_PASSWORD="minhasenha"; node server.js`)

---

## 📁 Estrutura
```
server.js          → servidor, API, bate-papo em tempo real
seed.json          → cardápio inicial (usado só na primeira vez)
render.yaml        → configuração pronta pro Render
public/
  index.html       → páginas do site
  css/style.css    → visual (tema praia)
  js/app.js        → cardápio, carrinho, pedido no WhatsApp
  js/chat.js       → bate-papo
  js/admin.js      → painel admin
  js/music.js      → rádio de música eletrônica (sintetizada)
  img/             → logo e ícone
```

🔞 Venda de bebidas alcoólicas proibida para menores de 18 anos. O site pede essa confirmação antes de enviar o pedido.

---

## 🔐 Equipe (botão "Equipe" no topo)

| Login | Cargo | Pode |
|---|---|---|
| karen, juninho, madsondanilo | Admin | Tudo: painel (dashboard), preços, nomes, descrições, fotos, estoque, endereço, WhatsApp, pedidos e coroa no chat |
| smoke | Funcionário | Tela **Pedidos dos clientes** (alarme, aceitar/recusar, saiu/pronto/concluir) e coroa no chat |

- A senha inicial vem da variável `TEAM_DEFAULT_PASSWORD` no Render (não fica no código).
- Aceitar um pedido dá **baixa no estoque**; recusar depois de aceito devolve. Tudo fica nas **movimentações** da aba 📦 Estoque.
- Bate-papo: coroa ouro = equipe logada • prata = moderador (silencia, expulsa, bane) • bronze = sub-moderador (só silencia). Botão 🚫 mostra banidos e silenciados.
- Sem Upstash, pedidos, estoque, fotos e logins voltam ao padrão quando o Render reinicia.
