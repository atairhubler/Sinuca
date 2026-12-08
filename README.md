# Mira de Sinuca

Ajudante de mira para sinuca, feito para o celular. Você coloca as bolas na tela como estão na mesa real e o app mostra onde bater.

É um app web puro (HTML, CSS e JavaScript, sem build e sem dependências). Só as fontes vêm do Google Fonts; sem internet ele usa fontes padrão.

## O que faz

- **Mira direta:** bola fantasma, linha até a caçapa, ângulo de corte, quanto da bola pegar e por qual lado.
- **Dificuldade** de cada tacada (fácil, média, difícil, muito difícil) e aviso de **bola bloqueando** o caminho.
- **Tabela de uma banda:** a bola alvo bate numa lateral antes da caçapa, ou a branca bate na lateral antes de chegar na bola.
- **Força sugerida** (suave, média, forte), que você pode trocar.
- **Onde a branca para** depois da tacada, com seguida, puxada e efeito lateral, e qual é a **próxima tacada**. No modo automático ele escolhe o efeito que deixa a próxima tacada mais fácil.
- **Bola branca desenhada** com o ponto onde bater com o taco. Toque ou arraste no desenho para escolher outro ponto.
- **Regras do grupo:** 2 jogadores ou duplas (par e ímpar, definido pela primeira bola que cair) e 3 jogadores (faixas de bolas ajustáveis). Bolas de 2 a 15.
- **Modo treino:** sorteia bolas na mesa, você escolhe a jogada de cabeça e depois confere com o app.
- **Foto da mesa (experimental):** tire uma foto de cima, marque os 4 cantos do pano e o app tenta achar as bolas. Confira os números antes de aplicar.
- Mesa grande (2,54 × 1,27 m), média ou pequena. Bolas de 5,2 cm.

## Como usar

1. Arraste a branca e as outras bolas para onde estão na mesa real.
2. Toque no jogador da vez (A, B ou C).
3. Leia a sugestão: mire o centro da branca no centro da bola fantasma (círculo tracejado amarelo).
4. Quando uma bola cair, toque em **Caiu**. Reposicione as bolas e repita.

Toque numa bola para escolher o alvo e numa caçapa para trocar o destino. Dois dedos dão zoom.

## Rodar no computador

Dê dois cliques em `index.html`. Funciona direto do arquivo, mas o modo instalável e o uso offline só funcionam por `http`.

Para testar por `http` (Windows):

```powershell
powershell -ExecutionPolicy Bypass -File .\servir.ps1
```

Abra `http://localhost:8080`. O script também mostra o endereço da rede local, para abrir no celular (computador e celular no mesmo Wi-Fi).

## Usar no celular como app

O navegador só deixa instalar um app web e só ativa o modo offline em **https**. O jeito mais simples é publicar esta pasta em uma hospedagem estática gratuita, por exemplo o **GitHub Pages**:

1. Crie um repositório no GitHub e envie esta pasta (`git remote add origin ...` e `git push -u origin main`).
2. No repositório, abra **Settings > Pages**, escolha a branch `main` e a pasta raiz.
3. Abra o endereço que o GitHub mostrar no celular.
4. No Chrome do Android: menu e **Instalar app** (ou **Adicionar à tela inicial**). No iPhone, no Safari: **Compartilhar** e **Adicionar à Tela de Início**.

Depois de aberto uma vez com internet, o app abre offline.

Ao mudar qualquer arquivo, aumente o número de `CACHE` em `sw.js` para os aparelhos pegarem a versão nova.

## Autoteste

Abra `index.html#selftest`. O resultado aparece numa tela preta com `PASS` e `FAIL` e testa a geometria (corte, bola fantasma, bloqueio, tabela, posição da branca), o modo treino e a leitura por foto com uma imagem sintética.

No Edge sem janela:

```powershell
& "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe" --headless=new --disable-gpu --virtual-time-budget=8000 --dump-dom "file:///E:/Repositorio/Sinuca/index.html#selftest"
```

## Arquivos

| Arquivo | Para que serve |
| --- | --- |
| `index.html` | Página e estilos |
| `app.js` | Mesa, geometria da tacada, tabela, força, efeito, treino e interface |
| `vision.js` | Leitura da mesa por foto |
| `sw.js`, `manifest.webmanifest`, `icons/` | Instalação e uso offline |
| `selftest.js` | Autoteste |
| `servir.ps1` | Servidor local para testes |

## Limites conhecidos

- A **dificuldade, a força e a posição final da branca são estimativas** pela geometria. Pano, bola, mesa e efeito mudam o resultado. Ajuste os números depois de testar na mesa real (`LEVELS`, `forceInfo` e `cueFinish` em `app.js`, e os cortes de dificuldade em `evalShot`).
- Só **tabela de uma banda**. Não há tabela de duas bandas nem de três.
- O **efeito lateral** só muda a saída da branca quando ela rebate numa lateral, e o app não corrige o desvio do taco. A branca é simulada como um ponto que rebate no máximo uma vez.
- A **leitura por foto** depende de luz uniforme, foto de cima e cor das bolas parecida com a esperada. Sempre confira os números.
- A mesa é um retângulo ideal: caçapas, borrachas e bolas seguem as medidas fixas definidas no topo de `app.js`.
