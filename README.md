# Orla Maceió — Portal Imobiliário de Maceió e Alagoas

Portal imobiliário HTML5 + Node.js (Express) integrado ao **Cloud Firestore** e implantado no **Google Cloud Run**, com foco em **aluguel mensal**, **venda** e **lançamentos** em Maceió e Alagoas, além de feed editorial de **Guias, Artigos e Eventos Hoje em Maceió**.

## Como gerenciar seus dados direto no Console do Cloud Firestore

Acesse o banco **`orla-maceio-db`** no Console do Google Cloud / Firestore:

### 1. Alterar marca, WhatsApp, CRECI e redes sociais (`configuracoes/site`)
Edite o documento `site` na coleção **`configuracoes`**:
- `nomeMarca`: nome exibido no topo, rodapé e títulos
- `slogan`: subtítulo da marca
- `whatsapp`: número apenas com dígitos, ex.: `5582999990000`
- `whatsappFormatado`: ex.: `(82) 99999-0000`
- `email`, `creci`, `instagram`, `cidadePadrao`

As alterações refletem automaticamente no site, sem precisar fazer novo deploy.

### 2. Cadastrar ou editar imóveis (`imoveis`)
Crie ou duplique um documento na coleção **`imoveis`** com os campos:
- `codigo` (ex.: `"OM-107"`), `titulo`, `finalidade` (`"aluguel"`, `"venda"` ou `"lancamento"`)
- `tipo` (`"Apartamento"`, `"Casa"`, `"Casa em condomínio"`, `"Cobertura"`, `"Studio"`, `"Flat"`, `"Terrenos e lotes"`, `"Comercial"`, `"Quarto e sala"`)
- `estagio` (`"Pronto para morar"`, `"Lançamento"`, `"Em construção"`, `"Pré-lançamento"`)
- `cidade`, `regiao` (`"Maceió"`, `"Litoral Sul"`, `"Litoral Norte"`), `bairro`
- `valor` (número), `condominio` (número), `iptu` (número), `precoAPartirDe` (booleano)
- `area`, `quartos`, `suites`, `banheiros`, `vagas` (números)
- `diferenciais` (array de strings)
- `descricao`, `configuracaoTexto`
- `fotos` (array de URLs públicas `https://...` ou caminhos em `/images/...`)
- `latitude`, `longitude` (números para o pino no mapa)
- `ativo` (`true` para exibir no site), `destaque` (`true`/`false`), `criadoEm` (ISO string)

### 3. Publicar Guias, Artigos ou "Eventos hoje em Maceió" (`publicacoes`)
Crie um documento na coleção **`publicacoes`**:
- `tag`: `"Evento"`, `"Guia"` ou `"Artigo"`
- `titulo`, `resumo`, `conteudo`, `capa` (URL da foto), `bairro`, `cidade`
- Para eventos: `dataEvento` no formato `"YYYY-MM-DD"`, `horario`, `local`, e `destaqueHoje: true` se quiser fixar no filtro **Hoje em Maceió**
- `publicado`: `true`, `criadoEm` (ISO string)

### 4. Consultar leads, anúncios enviados e alertas
- `leads`: contatos enviados pelos botões **Tenho interesse** e **Fale com a gente**
- `anuncios`: imóveis enviados por proprietários pelo botão **Anunciar**
- `alertas`: buscas salvas pelo botão **Salvar busca** e pelo bloco **Criar alerta**

## Como rodar localmente

```bash
bun install
node scripts/seed.js
npm start
```

## Domínio personalizado no Cloud Run
- **Gratuito (Starter Tier ou projeto faturado)**: subdomínio `<subdominio>.cloud.run` mapeado direto no Cloud Run.
- **Domínio comprado (ex.: `orlamaceio.com.br`)**: após ativar faturamento no projeto GCP (upgrade do Starter Tier para projeto padrão), mapeie o domínio via Cloud Run Domain Mappings ou Cloud Load Balancer e aponte os registros DNS no seu provedor (Registro.br, Cloudflare, etc.) com SSL automático.
