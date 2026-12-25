/*
 * whatsnew.js
 * Novidades de cada versão (mostradas uma vez depois de atualizar) e o guia
 * com a rotina recomendada de uso da Central.
 */
import { esc } from './ui.js';

const $ = (sel, el = document) => el.querySelector(sel);
const KEY = 'ct-seen-version';

export const CHANGELOG = [
  ["20.8", "Dia forte de cada hábito", ["Hábitos: mostra em que dia da semana você mais cumpre cada um (últimas 12 semanas)."]],
  ["20.7", "Recorde de cada hábito", ["Hábitos: cada cartão mostra a maior sequência que você já fez."]],
  ["20.6", "Histórico completo", ["Jornada: o histórico agora pode mostrar todos os seus passos, não só os últimos 14."]],
  ["20.5", "Este mês x mês passado", ["Jornada: compara os dias de 1% deste mês com o mesmo período do mês anterior."]],
  ["20.4", "Contador de voltas", ["Jornada: conta quantas vezes você retomou depois de uma pausa. Recomeçar é parte do processo."]],
  ["20.3", "Como têm sido os passos", ["Jornada: quantos dos últimos passos foram fáceis, ok ou difíceis."]],
  ["20.2", "Previsão do próximo marco", ["Jornada: no ritmo das últimas 2 semanas, a data aproximada em que você chega ao próximo marco."]],
  ["20.1", "Seu dia mais forte", ["Jornada: qual dia da semana você mais cumpre o 1% e qual pede mais atenção (a partir de 14 dias feitos)."]],
  ["20.0", "Constância em 30 dias", ["Jornada: em quantos dos últimos 30 dias você fez o 1% (ou desde que começou), em número e porcentagem."]],
  ["19.9", "Marcadores do mês", ["Diário: resumo dos marcadores que mais apareceram no mês."]],
  ["19.8", "Cumpriu a intenção?", ["Diário: se você definiu uma intenção na véspera, marque se cumpriu: sim, em parte ou não."]],
  ["19.7", "Diário em texto", ["Diário: baixe todas as entradas em um arquivo de texto, fácil de ler. O arquivo sai sem senha: guarde em lugar seguro."]],
  ["19.6", "Humor por marcador", ["Diário: compara o humor médio dos dias de cada marcador, para você ver o que costuma andar junto com os dias bons."]],
  ["19.5", "Outra pergunta", ["Diário: não curtiu a pergunta do dia? Toque em ↻ para ver outra."]],
  ["19.4", "Busca com destaque", ["Diário: na busca, o trecho mostrado é onde a palavra aparece, já destacada."]],
  ["19.3", "Filtrar por marcador", ["Diário: filtre as entradas por marcador (Trabalho, Família, Treino…)."]],
  ["19.2", "Filtrar por humor", ["Diário: toque num emoji acima das entradas para ver só os dias com aquele humor. Toque de novo para limpar."]],
  ["19.1", "Sequência de escrita", ["Diário: no topo, quantos dias seguidos você escreveu e quantos neste mês."]],
  ["19.0", "Contador de palavras", ["Diário: mostra quantas palavras você já escreveu no dia."]],
  ["18.9", "O que mudou nos gastos", ["Finanças: as categorias que mais subiram ou caíram em relação ao mesmo período do mês anterior."]],
  ["18.8", "Como você pagou", ["Finanças: divisão do mês por forma de pagamento (Pix, débito, crédito, dinheiro)."]],
  ["18.7", "Aviso de lançamento em dobro", ["Finanças: se o mesmo valor e descrição aparecem duas vezes no mesmo dia, um aviso pede para conferir."]],
  ["18.6", "Repetir lançamento hoje", ["Finanças: ao abrir um lançamento, o botão “Repetir hoje” cria uma cópia com a data de hoje."]],
  ["18.5", "Desfazer lançamento", ["Finanças: lançou errado? O aviso do lançamento rápido agora tem “Desfazer” (inclusive para compras parceladas)."]],
  ["18.4", "“anteontem” e “dia 5”", ["Finanças: o lançamento rápido entende “anteontem” e “dia 5” (o último dia 5 que passou)."]],
  ["18.3", "Prévia do lançamento", ["Finanças: enquanto você escreve ou fala, aparece o que foi entendido (valor, categoria, pagamento e data) antes de adicionar."]],
  ["18.2", "Repetir gastos frequentes", ["Finanças: os gastos que você mais repete viram botões no lançamento rápido. Toque, confira e adicione."]],
  ["18.1", "Dias sem gasto", ["Finanças: contador de dias do mês sem nenhuma saída lançada (aparece a partir de 3 dias com gasto)."]],
  ["18.0", "Quanto dá para gastar por dia", ["Finanças: no mês atual, mostra quanto sobrou das entradas e quanto isso dá por dia até o fim do mês."]],
  ["17.9", "Esqueceu de marcar ontem?", ["Até as 14h, se o 1% de ontem não foi marcado, aparece um botão para registrar o que você fez e esqueceu. Sua sequência não se perde por esquecimento."]],
  ["17.8", "Frase do dia por voz", ["A frase do dia ganhou microfone: toque, fale como foi o seu dia e pronto."]],
  ["17.7", "Marcar todos os hábitos", ["Cartão de hábitos com botão “Marcar todos”, para quando você fez tudo e quer registrar de uma vez."]],
  ["17.6", "Conquistas do 1%", ["Novas conquistas no Progresso: Primeiro passo, Semana 1% (7 dias seguidos), Raízes (30 dias de 1%) e Dias completos (10)."]],
  ["17.5", "Baixar a Jornada", ["Em Ajustes → Seus dados: baixe toda a sua Jornada 1% em planilha (data, área, ação, nível, versão mini, como foi, bônus e o que evitou)."]],
  ["17.4", "Sequência da água", ["O cartão de água mostra quantos dias seguidos você bateu a meta (o dia leve conta pela metade da meta)."]],
  ["17.3", "Humor na tela inicial", ["Se você ainda não marcou o humor do dia, o cartão “Vida hoje” na tela inicial mostra os 5 emojis: um toque e pronto."]],
  ["17.2", "Lembrete do seu porquê", ["Se você escreveu o seu porquê em Propósito, ele aparece no topo do Hoje em dias alternados, no lugar da afirmação. Motivação que vem de dentro dura mais."]],
  ["17.1", "Histórico do 1%", ["Jornada 1%: lista dos seus últimos 14 passos (o que fez, em que dia, se foi a versão mini e como foi). Dá para ver a escada que você já subiu."]],
  ["17.0", "Cartão do 1% mais enxuto", ["As opções extras do seu 1% (mais fácil, fácil demais, meu próprio 1%, uma coisa a menos e dia leve) foram para “⋯ Mais opções”. O cartão mostra só o essencial."]],
  ["16.9", "Modo simples organizado", ["No modo simples, os cartões seguem a ordem do dia: seu 1%, humor, água, hábitos, vitórias, gratidão, frase do dia e só depois o resto. Menos rolagem, mais ação."]],
  ["16.8", "Copos à vista", ["Cartão de água com um copinho para cada copo da meta: toque no copo para marcar até ali (tocar no último desmarca). Fica fácil ver quanto falta."]],
  ["16.7", "Som e vibração", ["Em Ajustes → Comemoração: escolha tocar um som curto e/ou vibrar de leve ao concluir o 1%, metas e rotinas, e ligue ou desligue o “bom dia”."]],
  ["16.6", "Pergunta da semana", ["Jornada 1%: toda semana uma pergunta curta de reflexão (ex.: “o que ficou mais fácil do que era antes?”). Responder em uma frase ajuda a perceber a evolução."]],
  ["16.5", "Desfazer em um toque", ["Marcou o 1% ou um copo d’água sem querer na tela inicial? O aviso agora tem o botão Desfazer."]],
  ["16.4", "Guia rápido", ["Para quem está começando: um cartão no topo do Hoje explica a rotina de 30 segundos por dia (1%, água e humor, uma vitória). Some sozinho depois dos primeiros dias ou quando você fechar."]],
  ["16.3", "Dia completo", ["1% feito, meta de água, humor marcado e uma vitória ou gratidão = 🌟 Dia completo. O selo aparece no topo do Hoje com a contagem de quantos dias completos você já teve."]],
  ["16.2", "Água no ritmo", ["Cartão de água: uma marquinha mostra onde você deveria estar a essa hora, e um aviso diz quantos copos faltam para entrar no ritmo do dia."]],
  ["16.1", "Intenção do mês", ["Defina em uma frase a sua intenção para o mês (ex.: “dormir melhor”, “gastar com consciência”). Ela fica no topo do Hoje o mês inteiro."]],
  ["16.0", "Equilíbrio entre as áreas", ["Jornada 1%: uma barra mostra quanto do seu 1% foi para corpo, mente, dinheiro, relações, organização e suas trilhas. Assim fica fácil ver qual área está ficando para trás."]],
  ["15.9", "Planta na tela inicial", ["O cartão “Vida hoje” na tela inicial mostra a sua planta 1% e a sequência de dias."]],
  ["15.8", "Seu dia em um olhar", ["Topo do Hoje: o resumo do dia em bolinhas (1%, água, humor, hábitos e vitórias), que ficam verdes conforme você cumpre."]],
  ["15.7", "Linha do tempo da gratidão", ["Diário: todas as coisas boas que você anotou, em ordem, num só lugar."]],
  ["15.6", "Mural de vitórias", ["Jornada 1%: todas as vitórias do mês num mural (pequenas vitórias, vitória do dia e bônus). Para lembrar, nos dias difíceis, de tudo que já deu certo."]],
  ["15.5", "Pausa sem culpa", ["Viagem, doença ou férias? Na Jornada 1%, pause a sequência por 3, 7 ou 14 dias. Os dias de pausa não quebram a corrente."]],
  ["15.4", "1% que se ajusta sozinho", ["Depois do 1%, diga como foi: fácil, ok ou difícil. Três “fácil” seguidos sobem um degrau sozinhos e dois “difícil” descem um. O desafio fica sempre no ponto certo."]],
  ["15.3", "Dica do dia", ["Uma dica prática e curta por dia para melhorar 1% (sono, dinheiro, foco, relações), com botão para ver outra."]],
  ["15.2", "Hora de dormir", ["À noite, o cartão da tela inicial e o topo do Hoje mostram quanto falta para a sua hora ideal de deitar, calculada pelo seu horário de acordar e pela sua necessidade de sono."]],
  ["15.1", "Dia leve", ["Dia difícil? Ative o dia leve no seu 1%: as metas do dia caem pela metade e a versão mais fácil já vale. Constância também é saber pegar leve sem desistir."]],
  ["15.0", "Recordes e marcos", ["Sua maior sequência de 1% aparece no cartão, e você ganha um aviso quando bate um novo recorde.", "Marcos especiais aos 10, 25, 50, 100, 200 e 365 dias de 1%."]],
  ['14.9', 'Vida: mais rápida', ['A aba Vida e o cartão da tela inicial ficaram bem mais rápidos: a Central só recalcula seus dados quando algo muda, o que deixa os toques (água, 1%, hábitos) instantâneos mesmo com meses de registros.']],
  ['14.8', 'Vida: versão mini para dias difíceis', ['Depois das 20h, se o 1% ainda não foi feito, aparece a versão mini (o degrau anterior, ainda mais fácil). Ela mantém a sequência viva sem contar para subir de nível. Melhor pequeno do que zero.', 'O cartão da tela inicial avisa à noite: “Ainda dá tempo”.']],
  ['14.7', 'Vida: sua própria trilha 1%', ['Na Jornada 1%, crie uma trilha sua (inglês, violão, corrida…) com os degraus do mais fácil ao mais difícil. Ela entra no rodízio do seu 1%, sobe de nível a cada 3 vezes e fica em foco nos primeiros 7 dias.']],
  ['14.6', 'Vida: compartilhe e tenha um parceiro', ['Jornada 1%: “Compartilhar minha evolução” manda um resumo (dias de 1%, sequência e % de melhora) pelo WhatsApp ou onde quiser.', '“Resumo para um parceiro”: um check-in da semana para mandar a um amigo que te cobre. Ter alguém acompanhando aumenta muito a chance de manter o hábito.']],
  ['14.5', 'Vida: desde o começo', ['Jornada 1%: compara a sua primeira semana registrada com a última (água, sono, humor, dias de 1%, vitórias e peso). É o “antes e depois” da sua evolução.']],
  ['14.4', 'Vida: calendário do 1%', ['Jornada 1%: calendário das últimas 18 semanas, um quadradinho por dia. Verde claro é 1% feito e verde forte é 1% com bônus ou com “uma coisa a menos” cumprida. Dá para ver a constância crescendo.']],
  ['14.3', 'Vida: bônus e uma coisa a menos', ['Bônus opcional: depois do seu 1%, aparece um mini desafio extra (tomar 10 min de sol, mandar um áudio carinhoso…). Fez? Ganha XP e confete. Não curtiu? Troque por outro.', 'Uma coisa a menos: escolha algo para evitar hoje (celular na cama, doce, reclamar, delivery…) e à noite marque se conseguiu. Tirar 1% do que atrapalha também é evoluir.']],
  ['14.2', 'Vida: planeje o 1% de amanhã', ['Depois de fazer o seu 1% (ou a partir das 17h), escolha a área de amanhã e diga quando e onde vai fazer (ex.: “às 7h, logo depois do café”). De manhã o plano aparece junto do seu 1%. Decidir quando e onde aumenta muito a chance de fazer.']],
  ['14.1', 'Vida: bom dia com o seu 1%', ['Na primeira vez que você abre a Central de manhã (até 13h), aparece o seu 1% do dia com a sua planta e a sequência. Um toque marca como feito. Dá para desligar o aviso.']],
  ['14.0', 'Vida: comemore cada passo', ['Confete na tela quando você faz o seu 1%, bate a meta de água ou completa uma rotina. Comemorar torna o hábito prazeroso, e hábito prazeroso se repete.', 'Mensagens de incentivo diferentes a cada 1% feito.']],
  ['13.9', 'Vida: calma e gratidão em um toque', ['1 minuto para respirar: um toque abre a respiração guiada de 1 minuto (bom para ansiedade, cansaço ou dispersão) e conta na meditação.', 'Uma coisa boa de hoje: anote uma gratidão em segundos, até 3 por dia.']],
  ['13.8', 'Vida: semana à vista e ritual de domingo', ['Seu 1% mostra os últimos 7 dias em bolinhas: dá para ver a consistência de relance.', 'Ritual da semana (sábado, domingo ou segunda): em 2 minutos você dá uma nota para a semana, anota o que funcionou e escolhe o 1% da próxima semana, que aparece no topo do Hoje.']],
  ['13.7', 'Vida: pequenas vitórias e tema da semana', ['Pequenas vitórias no Hoje: anote em um toque o que deu certo (acordei no horário, recusei o doce…) e veja quantas foram na semana.', 'Uma frase por dia agora mostra o que você escreveu há 1 semana, 1 mês ou 1 ano.', 'Tema da semana na Jornada 1%: a Central sugere a área em que você menos praticou e foca o seu 1% nela por 7 dias.']],
  ['13.6', 'Vida: planta, folga e prêmios', ['Sua planta 1%: cresce a cada dia de 1% (semente → broto → mudinha → planta → árvore → floresta) e fica com sede se o dia passar das 18h sem o seu 1%.', 'Folga semanal 🧊: perder um dia por semana não quebra a sua sequência.', 'Prêmios: escolha uma recompensa para 7, 14, 30, 60, 100 ou 365 dias de 1%. A Central avisa quando você ganhar.', 'Às segundas e terças, o resumo da semana passada aparece no seu 1%.']],
  ['13.5', 'Vida: 1% do seu jeito', ['Seu 1% se ajusta a você: “Mais fácil” desce um degrau e “Fácil demais” sobe um. Pequeno e feito vale mais que grande e adiado.', '“Meu próprio 1%”: escreva a sua ação pequena do dia.', 'Você vs você de 4 semanas atrás: dias de 1%, água, sono, humor e hábitos, comparados com você mesmo, a única comparação que importa.']],
  ['13.4', 'Vida: 1% melhor todo dia', ['Seu 1% de hoje: uma única ação bem pequena por dia (ex.: beber 1 copo d’água ao acordar, ler 1 página, anotar 1 gasto). Toque em Feito e pronto.', 'Ela evolui sozinha: a cada 3 vezes numa área você sobe de nível e a ação fica um pouquinho maior (ex.: respirar 3 vezes → meditar 3 min → meditar 10 min). São 5 áreas: corpo, mente, dinheiro, relações e organização.', 'Nova aba Jornada 1%: curva de juros compostos (30 dias = +35%, 1 ano = 37x), seus marcos e de onde você saiu e onde está em cada área. Dá para focar numa área só.', 'Modo simples (padrão): a aba Vida mostra só o essencial (seu 1%, hábitos, uma frase sobre o dia, água e humor). “Ver tudo” abre todas as ferramentas.', 'O 1% do dia também aparece no cartão da tela inicial, com um toque para marcar.']],
  ['13.3', 'Vida: cartas, índice de vida e 3 grandes', ['Cartas para o seu eu do futuro (3 meses, 6 meses, 1 ano ou 5 anos): ficam lacradas até a data e aparecem no Hoje quando chegam.', 'Índice de vida do mês (0 a 100), juntando metas do dia, hábitos, metas do mês, roda da vida, quanto sobrou e humor, com evolução de 6 meses no Progresso.', '3 grandes da semana: as três coisas pessoais que fariam a semana valer a pena, com check, na aba Semana e no topo do Hoje.']],
  ['13.2', 'Vida: dinheiro com destino', ['Planejamento mostra quanto ainda está sem destino (“dê um trabalho a cada real”) ou se o plano gasta mais do que entra.', 'Despesas do ano (IPVA, IPTU, Natal, viagem…): a Central divide por 12, mostra quanto guardar por mês e já inclui no plano.', 'Imprevistos: quando uma categoria estoura, a Central sugere cobrir com a folga de outra e ajusta o orçamento com um toque.', 'Fôlego financeiro: quantos meses e dias a sua reserva cobre do seu custo de vida.']],
  ['13.1', 'Vida: o que me faz bem e experimentos', ['Progresso → O que me faz bem: ranking dos fatores que sobem ou derrubam seu humor, sua energia e o sono da noite seguinte (movimento, meditação, hábitos, comida, marcadores do dia…), comparando dias com e sem cada um.', 'Experimentos pessoais: teste uma mudança por 7 a 30 dias (ex.: sem café depois das 14h) e a Central compara humor, sono, energia, prontidão, gastos ou peso com o período anterior e diz se valeu a pena.']],
  ['13.0', 'Vida: hábitos atômicos', ['Cada hábito agora tem identidade (“sou uma pessoa que…”), gatilho (“depois de…”) e versão de 2 minutos, como no método dos hábitos atômicos.', 'Não falhe duas vezes: se o hábito passou ontem, ele fica marcado com ⚠️ no Hoje e na aba Hábitos, e você ganha um aviso ao voltar.', 'Votos de identidade: cada dia marcado conta um voto para quem você quer ser. Também conta quantas vezes você voltou depois de uma falha.', 'Hábitos para largar (ex.: sem refrigerante): você marca quando evitou.']],
  ['12.9', 'Vida: energia, dívida de sono e prontidão', ['Novo cartão Energia de hoje, inspirado nos apps de sono e recuperação: nota de prontidão de 0 a 100 (sono x necessidade, dívida de sono, qualidade, energia e treino de ontem) com recomendação de dia forte, moderado ou de recuperação.', 'Dívida de sono dos últimos 14 dias (noites recentes pesam mais) e quanto dormir a mais para pagar.', 'Curva de energia do dia pelo seu horário de acordar: pico da manhã, queda da tarde, segundo pico e hora ideal de deitar, com marcação de agora.', 'Necessidade de sono ajustável em Ajustes. A aba Pessoas foi para o fim e o lembrete dela no Hoje pode ser escondido em Personalizar.']],
  ['12.8', 'Vida: foco, revisões e palavra do ano', ['Estudos: timer de foco de 25 min (Pomodoro) que soma os minutos sozinho ao terminar.', 'Metas → Mês: revisão do mês (conquistas, aprendizados, foco do próximo). Metas → Ano: palavra do ano e reflexão do ano.', 'A palavra do ano aparece no topo do Hoje.', 'Cartão da tela inicial avisa “Beber água” quando você está atrás do ritmo do dia.']],
  ['12.7', 'Vida: estudos e próximos 7 dias', ['Estudos no Hoje: some 15 min, 30 min ou 1h, anote o curso ou tema e defina a meta diária. Também vale para metas semanais e mensais (ex.: estudar 5h na semana) e aparece no relatório.', 'Próximos 7 dias no Hoje: contas fixas a vencer ou atrasadas, salário ainda não lançado, fatura do cartão, aniversários, prazos de objetivos e fim de desafios.', 'Finanças: quanto suas assinaturas fixas custam por ano.', 'Abas com ícones e Metas logo depois de Hoje.']],
  ['12.6', 'Vida: metas com histórico e projeção', ['Cada meta mostra os períodos anteriores (batida ou não) e a sequência de semanas, meses ou dias seguidos batendo.', 'Projeção: “no ritmo atual, você chega a X ao fim da semana, mês ou ano”.', 'A aba Semana mostra as metas semanais daquela semana na revisão.']],
  ['12.5', 'Vida: pessoas que importam', ['Nova aba Pessoas: cadastre família, amigos e mentores, defina de quanto em quanto tempo quer falar com cada um e registre “Falei hoje” com uma nota do que conversaram.', 'Aniversários dos próximos 30 dias, com botão “Dei parabéns”.', 'O Hoje lembra de aniversário de hoje ou amanhã e de quem está há mais tempo sem notícias.']],
  ['12.4', 'Vida: cartão de crédito e parcelas', ['Forma de pagamento em cada gasto (Pix, débito, crédito ou dinheiro).', 'Compra parcelada: no crédito, informe as parcelas e a Central lança uma por mês. Apagar uma parcela apaga a compra inteira.', 'Cartão de crédito: fechamento, vencimento e limite. Mostra a fatura aberta, a próxima fatura já comprometida, o limite livre e os parcelamentos em andamento.', 'Lançamento rápido entende “tv 3000 10x”, “uber 23,50 pix” ou “ifood 60 no crédito”.', 'Correção: valores com 4 dígitos ou mais sem ponto (ex.: 1500) agora são lidos certo no lançamento rápido.']],
  ['12.3', 'Vida: propósito, rotinas e desafios', ['Nova aba Propósito: afirmação do dia (inclusive as suas), seus 5 valores, visão de quem você quer ser em 5 anos, seu porquê e a Lista da vida (viagens, experiências, aprendizados e conquistas, com “planejando” e “realizado”).', 'Check-in da noite: “Vivi meus valores hoje?”, com média dos últimos 30 dias.', 'Rotinas da manhã e da noite no Hoje, com passos editáveis e aviso de rotina completa.', 'Desafios de 7, 21, 30, 66 ou 100 dias (ex.: 30 dias sem açúcar), com quadradinhos de cada dia, na aba Hábitos.', 'O Hoje mostra a afirmação do dia e seus valores no topo.']],
  ['12.2', 'Vida: planejamento do mês e metas por período', ['Finanças: Planejamento do mês, com salário fixo (valor e dia), outras entradas previstas, gastos previstos (fixos + orçamento), sobra prevista x real e meta de guardar em %.', 'Salário lançado com um toque e listado junto dos fixos.', 'Orçamento automático: pela média dos últimos 3 meses ou pela regra 50/30/20 (necessidades, desejos e investir), já respeitando as contas fixas.', 'Divisão real do mês em necessidades, desejos, investido e livre.', 'Nova aba Metas: diárias, semanais, mensais e anuais, com progresso calculado sozinho pelos seus registros (treinos, meditação, páginas, livros, diário, hábitos, gasto máximo, quanto guardou, peso) e aviso de “no ritmo” ou “atrás do ritmo”. Também dá para criar metas personalizadas com +1.', 'O Hoje mostra as metas da semana em andamento. A antiga aba “Metas e senha” virou “Ajustes”.']],
  ['12.1', 'Vida: ajustes', ['Hábitos subiram para o topo do Hoje, para marcar mais rápido.', 'Diário: entradas anteriores mostram os marcadores do dia.', 'Compartilhar meu dia: copia um resumo (água, sono, meditação, leitura, movimento, hábitos e vitória), sem o diário e sem finanças.']],
  ['12.0', 'Vida: sincronização mais segura entre aparelhos', ['Celular e tablet no mesmo dia: antes de salvar, a Central busca o que o outro aparelho registrou e soma em cima (ex.: água no celular e humor no tablet não se apagam mais).', 'Toques rápidos (+1 copo várias vezes) entram todos, em fila.', 'Com senha ativada, nada é salvo antes de o aparelho abrir a versão mais nova do dia.', 'Primeiros passos: na primeira vez, um cartão para ajustar as metas de água, sono, peso, altura, leitura e meditação.']],
  ['11.9', 'Vida: patrimônio e relatórios', ['Finanças: Patrimônio. Cadastre contas, investimentos e dívidas, atualize os saldos no mês e acompanhe o total e a evolução em gráfico.', 'Fixos do mês agora aceitam entradas também (ex.: salário), lançadas com um toque junto com as contas.', 'Progresso: Relatório do mês e Retrospectiva do ano em uma página (corpo, mente, dinheiro, conquistas, vitórias, aprendizados e gratidão), pronta para salvar em PDF.']],
  ['11.8', 'Vida: níveis, conquistas e sono em um toque', ['XP e nível: cada dia vale pontos pela nota das metas, diário, check-ins e hábitos, mais bônus por livro terminado e objetivo conquistado.', '14 conquistas (Hidratado, Escritor, Mente calma, Estante, Semana de ouro, Inquebrável…) com progresso, e aviso quando desbloquear uma.', 'Sono: botões “Vou dormir agora” e “Acordei agora”. A noite conta no dia em que você acorda.']],
  ['11.7', 'Vida: do seu jeito', ['Personalizar o Hoje: escolha quais cartões aparecem (ex.: esconder jejum ou medidas).', 'Finanças: toque num lançamento para editar valor, categoria, descrição, data ou tipo, e filtre por busca ou categoria, com o total do filtro.', 'Objetivos: Roda da vida, com nota de 1 a 10 para 9 áreas (saúde, carreira, finanças, relacionamento, família, amigos, lazer, crescimento e propósito), gráfico em teia e comparação com o mês anterior.', 'Diário: calendário do mês com a cor do humor de cada dia e um ponto onde você escreveu. Toque para abrir o dia.']],
  ['11.6', 'Vida: alimentação, medidas e IA', ['Alimentação: horário de cada refeição anotado sozinho, marcadores do dia (saudável, proteína, fast food, doce, refri, álcool) e % de refeições boas nos últimos 7 dias.', 'Jejum intermitente: inicie 12, 14, 16 ou 18h e acompanhe o tempo.', 'Medidas do corpo (cintura, quadril, braço e % de gordura) com a variação desde a última medição.', 'Diário: pote da gratidão, que sorteia uma das coisas boas que você já escreveu.', 'Semana: botão “Análise da semana com IA”, que manda os números, vitórias e aprendizados (sem o texto do diário) para o Assistente e devolve padrões e 3 ações para a próxima semana.']],
  ['11.5', 'Vida: check-in guiado de 30 segundos', ['Check-in da manhã (sono, humor, energia, peso e prioridade pessoal do dia) e da noite (humor e o que marcou, 3 coisas boas, vitória, aprendizado, intenção para amanhã e hábitos), um passo por tela.', 'O cartão “Vida hoje” na tela inicial chama o check-in na hora certa (manhã e depois das 19h).', 'Hoje mostra a prioridade do dia ou a intenção que você definiu na noite anterior.', 'Finanças: gráfico dos últimos 6 meses (entradas x saídas e sobra de cada mês) e os 5 maiores gastos do mês.', 'Peso: linha de média de 7 dias no gráfico, para enxergar a tendência sem o sobe e desce diário.']],
  ['11.4', 'Vida: objetivos e lembranças', ['Nova aba Objetivos: metas maiores (reserva de emergência, correr 10 km, viagem…) por área da vida, com progresso, histórico e o ritmo necessário por mês ou semana até o prazo. Ao guardar dinheiro num objetivo, dá para lançar nas finanças com um toque.', 'Diário: lembrança do que você escreveu há 1 semana, 1 mês, 3 meses, 6 meses ou 1 ano.', 'Backup completo da Vida pessoal (JSON) e restauração, em Metas e senha.']],
  ['11.3', 'Vida: atalho na tela inicial, meditações e achados', ['Tela inicial: cartão “Vida hoje” com a nota do dia, água, meditação, leitura e hábitos, e botão +1 copo sem sair das tarefas.', 'Meditação: 4 modos (Caixa 4-4-4-4, Relaxar 4-7-8, Coerência 5-5 e Livre) e durações de 3 a 20 min, com contagem de cada fase.', 'Diário: pergunta do dia para destravar a escrita e marcadores do que mais marcou o dia (trabalho, família, treino…).', 'Progresso: achados automáticos: o que melhora ou piora seu humor, horário médio de dormir e acordar com regularidade e hora ideal de deitar, e tendência do peso com previsão de quando bate a meta.']],
  ['11.2', 'Vida: orçamento, contas fixas e revisão da semana', ['Orçamento do mês por categoria, com barra de quanto já foi e quanto dá para gastar por dia até o fim do mês.', 'Contas fixas (aluguel, internet, academia…): cadastre uma vez e lance todo mês com um toque.', 'Nova aba Semana: anel de metas de cada dia, médias vs semana anterior, melhor dia, vitórias e aprendizados da semana e revisão (o que foi bem, o que melhorar, foco), com resumo para copiar.', 'Progresso: seu ano em humor, um quadradinho colorido por dia.', 'Valores como “2.300” agora são lidos certo (dois mil e trezentos).']],
  ['11.1', 'Vida: hábitos, livros e gasto por voz', ['Hábitos: crie os seus (ou escolha uma sugestão), marque no dia e acompanhe sequência, % em 30 dias e o quadradinho de cada dia.', 'Livros: lendo, quero ler e lidos, com progresso por páginas, nota em estrelas e meta de livros no ano. As páginas marcadas em Hoje somam no livro atual.', 'Finanças: lançamento rápido escrevendo ou falando, tipo “uber 23,50”, “mercado 180 ontem” ou “recebi 1500 freela”. A categoria é escolhida sozinha.']],
  ['11.0', 'Vida pessoal 🌱', ['Nova aba Vida (menu ou Mais → Vida pessoal): seu diário de evolução pessoal.', 'Hoje: água por copo, sono (dormi/acordei), peso com variação e IMC, humor e energia, alimentação por refeição, movimento, meditação e leitura, com nota do dia e sequências.', 'Meditação com timer e respiração guiada 4-4-4-4 (a tela não apaga).', 'Diário com gratidão, vitória do dia, aprendizado e intenção para amanhã, com microfone para ditar e busca.', 'Finanças pessoais: entradas e saídas por categoria, saldo do mês, % guardado e CSV.', 'Progresso: gráficos de peso, sono, água, humor e metas em 7, 30 ou 90 dias, com achados (ex.: sono x humor).', 'Privacidade: senha que criptografa tudo no seu aparelho antes de sincronizar.']],
  ['10.1.1', 'Microfone sempre visível', ['O botão de microfone agora aparece em qualquer navegador na Nova tarefa. Se o navegador não tiver ditado, ele abre o teclado e avisa para usar o 🎤 do teclado.']],
  ['10.1', 'Falar em vez de digitar', ['Nova tarefa e edição: botão de microfone no nome da tarefa, na descrição e nas etapas do checklist. Toque, fale e o texto aparece (toque de novo para parar).']],
  ['10.0.1', 'Sugestões do teclado', ['Os campos de texto agora liberam as sugestões, a correção automática e a letra maiúscula do teclado do celular e do tablet (antes estavam desligadas).']],
  ['10.0', 'Mapa 3D conversa com outras plataformas', [
    'Importar planta em imagem ou PDF (print do Floorplanner, PDF do arquiteto, foto da planta): vira o piso do mapa, na escala que você informar, para montar os itens por cima. Dá para ajustar a largura real e a transparência.',
    'Importar DXF do AutoCAD ou do SketchUp: as linhas viram paredes, com a escala detectada pelo arquivo (mm, cm ou m).',
    'Exportar DXF (AutoCAD, SketchUp, em metros, camadas por tipo de item), 3D .glb (Blender, SketchUp, visualizadores online) e SVG vetorial (Figma, Illustrator).',
  ]],
  ['9.9', 'Mais ideias de outras ferramentas', [
    'Ficha: Esconder até amanhã, segunda ou próximo mês (como o snooze do Linear e do Things). A tarefa some da lista até a data; o filtro Escondidas e a busca ainda acham.',
    'Tarefas recorrentes: selo 🔥 com quantas vezes seguidas você concluiu no prazo (como o habit tracker do TickTick).',
    'Projetos: Postar atualização com a saúde (🟢 no prazo, 🟡 em risco, 🔴 atrasado) e o que mudou, como o Project Updates do Linear. O card mostra a última e avisa quando passou de 7 dias.',
    'Mapa 3D: Planilha de itens com quantidade, medida, valor unitário e total.',
    'CRM: calendário do mês com os dias de envio.',
  ]],
  ['9.8', 'Ideias de outras ferramentas + links dos cursos', [
    'Plano de estudo: todos os cursos e livros agora abrem a página direta (sem busca no Google). Os cursos do Google Ateliê Digital, que saiu do ar, foram trocados por HubSpot Academy e FGV.',
    'Tarefas: modo Matriz (urgente x importante), inspirado no TickTick: Fazer agora, Agendar, Delegar e Depois. ☆ marca como importante.',
    'Tarefas: 📥 Triagem, inspirada no Linear: o que chegou sem prazo aparece um por vez para decidir em 1 toque (hoje, amanhã, semana que vem, urgente, delegar, já fiz ou lixeira).',
    'Projetos: indicadores ao abrir o projeto, inspirados no Todoist: em risco, progresso, concluídas na semana x semana passada e o ritmo necessário até o dia D.',
    'Correção: os botões Lista/Quadro voltaram a funcionar normalmente.',
  ]],
  ['9.7', 'Mais praticidade', [
    'Tarefas: Agrupar a lista por prazo, área, responsável, projeto ou marcação (fica lembrado).',
    'Tela inicial: contagem regressiva do próximo evento do mapa 3D, com atalho para o layout.',
    'Ficha: cole vários passos de uma vez no checklist (um por linha ou separados por ;).',
    'Mapa 3D: novos modelos Estúdio/live e Loja pop-up de merch.',
    'Busca: digite e toque em + Criar tarefa para criar na hora.',
    'Computador: aperte ? para ver os atalhos; novos atalhos T, A, G, P, E e S para ir às telas.',
  ]],
  ['9.6', 'Rodada forte 5', [
    'Ficha: estimativa de tempo (15 min a 1 dia) e responsável com 1 toque. O card mostra ⏱ e o Meu dia soma o trabalho restante, avisando quando passa de 6h focadas.',
    'Quadro (kanban): limite de 5 em andamento, com aviso quando passa.',
    'Painel B2C: Enviar resumo do mês por pilar, com meta, variação e ✅/⚠️.',
    'Projetos: Enviar cronograma com cada etapa, prazo, responsável e situação.',
    'Mapa 3D: 🎬 modo apresentação, com a câmera girando sozinha em volta do espaço (bom para mostrar à presidência ou ao patrocinador).',
    'Inferno Roxo: Escala do próximo evento, com coordenadores e voluntários aprovados por setor, pronta para o grupo.',
    'Growth: Enviar aprendizados dos testes validados e descartados.',
    'CRM: cadência de envios (último envio, intervalo médio, envios em 30 dias) com alerta de base esfriando ou de excesso.',
    'Agenda: Enviar semana, com prazos por dia e eventos do mapa 3D.',
  ]],
  ['9.5', 'Rodada forte 4', [
    'Meu dia: botão ⚡ O que faço agora? escolhe a próxima tarefa (plano de hoje, atraso, prioridade e prazo; pula bloqueadas e dependentes) e abre a ficha.',
    'Ficha: botão Duplicar cria uma cópia com checklist zerado.',
    'Painel B2C: quadro com os indicadores que mais pioraram e mais melhoraram em relação ao mês anterior.',
    'Financeiro: ranking de fornecedores dos últimos 90 dias, com valor e participação.',
    'CRM: desempenho por tipo de envio (newsletter, promoção, sócio, reativação, automação).',
    'Radar: organizações mais ativas em 30 dias, com toque para filtrar.',
    'Mapa 3D: orçamento estimado por item (valor unitário x quantidade), salvo no layout e no PDF do fornecedor.',
    'Equipe e 1:1: aviso quando a carga está desequilibrada entre as pessoas.',
    'Notas de reunião: Cobrar pendências monta a mensagem com as tarefas abertas da reunião, agrupadas por responsável.',
    'Assistente: + Meu atalho para salvar as perguntas que você faz sempre.',
  ]],
  ['9.4', 'Mais uma rodada forte', [
    'Tarefas: dependência na ficha ("Depende de"). O card mostra 🔗 enquanto a outra não termina e, ao concluir, a dependente é liberada com aviso e registro no andamento.',
    'Agenda: dias com mais de 6 tarefas ganham o botão Distribuir, que move as menos prioritárias para os próximos dias úteis mais leves.',
    'Mapa 3D: régua 📏 para medir a distância entre dois pontos do piso (ex.: palco até a primeira fileira).',
    'Financeiro: gráfico de saídas previstas por semana (8 semanas), destacando a semana de maior pagamento.',
    'Marca pessoal: banco de 12 ganchos para a primeira linha dos posts, com 1 toque para copiar.',
    'Inferno Roxo: voluntário aprovado ganha o botão Boas-vindas, com mensagem pronta com setor, missão e coordenador.',
    'Growth: calculadora de quantas pessoas o teste precisa para ser confiável.',
    'Relatório: exportar planilha das tarefas do período (com marcações e última nota).',
    'Projetos: Duplicar para outra data copia todas as etapas com os mesmos intervalos.',
    'Status semanal: botão PDF para mandar ou imprimir.',
  ]],
  ['9.3', 'Melhorias fortes em cada ferramenta', [
    'Ficha da tarefa: blocos de foco de 15, 25 ou 50 min com cronômetro; ao terminar, o tempo entra no andamento e a ficha soma o tempo investido.',
    'Painel B2C: tendência do próximo mês em cada indicador (pelos últimos meses) e se bate a meta.',
    'Financeiro: alerta de NF possivelmente duplicada (mesmo fornecedor, número, vencimento e valor).',
    'CRM: nota de 0 a 100 do assunto antes de enviar, com o que melhorar.',
    'Radar: Resumo da semana com as 8 notícias mais relevantes e as lições, pronto para mandar.',
    'Projetos: Mudar dia D empurra todas as etapas abertas junto.',
    'Notas de reunião: modelos de ata (alinhamento semanal, 1:1, patrocinador, fornecedor e pós-evento).',
    'Mapa 3D: checagem de segurança (itens fora da sala, sobrepostos e portas ou saídas obstruídas), também no PDF.',
    'Assistente: salvar a resposta como nota e copiar com 1 toque.',
    'Growth: calculadora de teste A/B com diferença, confiança e veredito.',
  ]],
  ['9.2', 'Seleção múltipla e alertas', [
    'Tarefas: toque em ☑ Selecionar e marque várias de uma vez para concluir, pôr no plano de hoje, adiar (amanhã ou +1 semana), mudar prioridade, mover de área ou mandar para a lixeira.',
    'Tarefas: filtros rápidos Paradas (em andamento sem nota há 7+ dias) e Bloqueadas (marcação Bloqueado). Só aparecem quando há alguma.',
    'Notificação: o resumo do dia avisa das tarefas paradas e das bloqueadas.',
    'Mapa 3D: botão 👁 mostra a vista de quem chega pela porta, na altura dos olhos (1,7 m).',
    'Mapa 3D: escolha a cor de cada item (ex.: cor do patrocinador no totem e no backdrop).',
  ]],
  ['9.1', 'Rodada avançada nas ferramentas', [
    'Growth: cada teste mostra quantos dias faltam, o checklist e a última nota, com atalho para a ficha. Ao marcar Validou ou Não validou, a tarefa do teste é concluída com o aprendizado.',
    'CRM: ranking dos assuntos que mais abriram e o de menor abertura, para repetir o padrão campeão.',
    'Radar: busca por palavra (organização, assunto, lição) e botão Compartilhar em cada notícia.',
    'Painel B2C: exportar planilha do mês (valor, mês anterior, meta e % da meta).',
    'Financeiro do Merchan: exportar planilha de todas as NFs para o financeiro.',
    'Marca pessoal: constância das últimas 8 semanas e sequência de semanas postando.',
    'Aprender marketing: treino com flashcards e placar de acertos.',
    'Referências: busca por palavra dentro da área.',
    'Inferno Roxo: resumo da estruturação para a presidência, pronto para mandar.',
    'Plano de estudo: criar o hábito de 30 min por dia útil como tarefa recorrente.',
  ]],
  ['9.0', 'Melhorias em cada ferramenta', [
    'Tarefas: selo "Parada há X dias" quando algo está em andamento sem nota nem marcação há 7 dias ou mais.',
    'Ficha da tarefa: mostra o link da tarefa (abrir em 1 toque) e com quem está aguardando.',
    'Status semanal: cada item em andamento leva a última nota da semana, e as tarefas marcadas como Bloqueado aparecem num bloco próprio.',
    'Equipe e 1:1: a pauta traz os bloqueios da pessoa e a última nota de cada entrega.',
    'Agenda: os eventos montados no mapa 3D aparecem no dia, com atalho para o layout.',
    'Projetos: botão Mapa 3D quando existe um layout com o mesmo dia D ou nome.',
    'Relatório da diretoria: bloco de próximos eventos no escritório, com lugares sentados.',
    'Notas de reunião: botão Enviar nota (WhatsApp, e-mail ou copiar).',
    'Relatório: indicador de andamento registrado (notas nas fichas) e quantas tarefas estão paradas.',
    'Playbook de evento: etapa para montar o layout no mapa 3D e contratar fornecedores pelo PDF.',
    'Assistente: atalhos Andamento das tarefas e Planejar o próximo evento.',
  ]],
  ['8.9', 'Mapa 3D mais completo', ['Desfazer e refazer no mapa 3D (botões ↶ ↷; no computador, Ctrl+Z). No computador também: Delete apaga, R gira e as setas movem o item.', 'Lotação estimada do layout: lugares sentados, pessoas em pé e % do piso livre.', 'A busca geral acha os eventos do mapa 3D e as marcações das tarefas, e abre a ficha da tarefa.', 'O Assistente conhece os próximos eventos montados no mapa (itens, sala e observações) para planejar montagem, fornecedores e divulgação.']],
  ['8.8', 'Espaços e eventos em 3D', ['Novo: mapa 3D do escritório em Mais › Espaços e eventos. Crie a base da sala e monte cada evento por modelo (watch party, summit, campeonato, coquetel, ativação).', 'Arraste palco, telão, mesas, PCs, totens e mais; gire, duplique em linha e ajuste medidas. Veja em 3D ou em planta.', 'Baixe a imagem 3D, a planta com medidas, o PDF para fornecedor ou o arquivo do layout, e gere a tarefa de montagem com checklist.']],
  ['8.7', 'Andamento à vista', ['O card mostra a última nota do andamento, sem precisar abrir a tarefa.', 'Na ficha: prazo rápido (Hoje, Amanhã, +3 dias, +1 semana).', 'Botão Enviar na ficha: manda o andamento formatado pelo WhatsApp (situação, checklist e últimas notas).']],
  ['8.6', 'Assistente no dia certo', ['O Assistente sempre usa a data e a hora de Brasília e não trata conversa de ontem como se fosse de hoje.', 'Conversa separada por dia (Hoje, Ontem…) e atalho para começar a conversa do dia.', 'O Assistente lê as marcações e as últimas notas da ficha de cada tarefa.', 'Toque numa marcação do card para ver todas as tarefas com ela.']],
  ['8.5', 'Ficha da tarefa', ['Toque em qualquer tarefa: abre a ficha com marcações de andamento (Orçamento pedido, Aprovado, Pago… ou crie as suas), checklist com progresso e um diário de notas com data e hora.', 'As marcações aparecem no card e a IA lê o diário para sugerir o próximo passo.']],
  ['8.4', 'Diretoria mais completa', ['Relatório mensal com projetos, experimentos de Growth e média do scorecard.']],
  ['8.3', 'Linha do tempo', ['Projetos: próximas 8 semanas com dias D e carga de tarefas, avisando choques e semanas pesadas.']],
  ['8.2', 'Seus playbooks', ['Projetos › Salvar como playbook: o processo vira modelo reaplicável, inclusive pelo Assistente.']],
  ['8.1', 'Assistente monta projetos', ['Peça "monta o drop da camisa para 12/12": o Assistente escolhe o playbook e cria o projeto com um toque.']],
  ['8.0', 'Reagendar com um toque', ['Toque no prazo de qualquer tarefa: Hoje, Amanhã, Sexta, Próxima segunda, 1 semana ou Sem prazo.']],
  ['7.9', 'Voluntários do Inferno Roxo', ['Área Inferno Roxo › Link de inscrição: página pública para divulgar; cada inscrição chega com notificação, WhatsApp e aprovação por setor.']],
  ['7.8', 'Navegação organizada', ['Mais agrupado em Gestão, Receita e dados, Seu crescimento e Sistema.', 'No computador, o menu do topo ganhou Projetos e Status.']],
  ['7.7', 'Área como cockpit', ['Cada área mostra também os projetos e os testes de Growth daquele pilar.']],
  ['7.5', 'Abre na hora', ['A Central abre direto do aparelho, mesmo com internet fraca; as atualizações continuam chegando sozinhas.', 'Sexta: a notificação já traz a nota da semana e o ponto fraco.']],
  ['7.3', 'Novidades e guia', ['Esta tela: o que mudou em cada atualização e a rotina recomendada (Mais › Novidades e guia).']],
  ['7.2', 'Programação de pagamentos', ['Financeiro: contas dos próximos 14 dias por data, pronto para mandar ao financeiro e marcar como agendadas.']],
  ['7.1', 'XML direto do Gmail', ['Anexo XML › Compartilhar › Tarefas: as contas da NF são criadas sozinhas.']],
  ['7.0', 'Scorecard do dono', ['Nota semanal de execução (prazo, foco, plano do dia, retornos e atrasos) no Status semanal.']],
  ['6.9', 'Importar XML da NF-e', ['Financeiro › Importar XML: fornecedor, valor, parcelas e vencimentos sem digitar.']],
  ['6.8', 'Assistente sincronizado', ['A conversa continua do notebook para o celular.']],
  ['6.7', 'Assistente por voz', ['🔊 Ouvir nas respostas e modo mãos livres.']],
  ['6.6', 'Lembrete na hora', ['Tarefa com horário avisa antes (Configurações) e abre a própria tarefa.']],
  ['6.5', 'Delegar e ata', ['→ Delegar: a tarefa vai para a pessoa e o WhatsApp abre com o pedido.', 'Notas: Gerar ata com IA.']],
  ['6.4', 'Tela inicial mais limpa', ['Captura rápida no topo e atalhos compactos.']],
  ['6.3', 'Projetos', ['Playbooks viram projetos com progresso, dia D, próxima etapa e revisão com IA.']],
  ['6.2', 'Várias demandas de uma vez', ['Cole ou compartilhe uma mensagem e a IA separa as tarefas.']],
  ['6.1', 'Peças conectadas', ['Radar vira ideia de growth; o Assistente conhece seus testes.']],
  ['6.0', 'Equipe e 1:1', ['Visão por pessoa e pauta da 1:1 pronta.']],
  ['5.9', 'Growth com ICE', ['Backlog de experimentos com nota ICE e ideias da IA.']],
  ['5.8', 'IA na tarefa', ['✨ Quebrar em passos e Pedir ajuda à IA dentro da tarefa.']],
  ['5.7', 'Quadro Kanban', ['Tarefas › Quadro: arraste entre as colunas.']],
  ['5.6', 'Busca global', ['Lupa no topo (Ctrl+K) busca em tudo.']],
  ['5.5', 'Status semanal', ['Pronto para o gestor, com versão executiva pela IA.']],
  ['5.4', 'Playbooks e triagem', ['Processos padrão viram tarefas com prazo; triagem de paradas.']],
  ['5.3', 'Compartilhar e cobrar', ['Compartilhar do Android, cobrar no WhatsApp, lembrete de fim do dia.']],
  ['5.2', 'Meu dia', ['Plano de hoje, Planejar com IA, Encerrar o dia e ditado por voz.']],
];

const cmp = (a, b) => {
  const pa = String(a).split('.').map(Number);
  const pb = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  return 0;
};

const ROUTINE = [
  ['Ao chegar (5 min)', 'Abra a Central, toque em Planejar com IA e aplique o plano de hoje (3 a 5 tarefas). Na segunda, defina também o foco da semana.'],
  ['Durante o dia', 'Capture tudo na hora (escreva, dite ou compartilhe). Mensagem com várias demandas: Colar mensagem. O que é dos outros: → Delegar.'],
  ['Retornos', 'Use o card Cobrar a equipe e o botão Cobrar. A Central marca a próxima cobrança sozinha.'],
  ['Merchan', 'Recebeu NF? Compartilhe o XML para a Central. Toda semana mande a programação de pagamentos ao financeiro.'],
  ['Fim do dia (3 min)', 'Encerrar o dia: o que ficou vai para amanhã e o aprendizado vira ideia de post.'],
  ['Sexta (15 min)', 'Status semanal + Scorecard do dono para o gestor; feche testes de Growth e registre os aprendizados.'],
  ['Mensal', 'Lance os KPIs no Painel, feche as NFs do mês e prepare a reunião de diretoria.'],
];

export function renderGuide() {
  return `<section class="card guide-card"><h2>Rotina recomendada</h2>
      <ol class="guide-list">${ROUTINE.map(([t, d]) => `<li><strong>${esc(t)}</strong><span>${esc(d)}</span></li>`).join('')}</ol></section>
    <section class="card guide-card"><h2>Novidades</h2>
      <div class="changelog">${CHANGELOG.map(([v, t, items]) => `<div class="cl-item"><span class="cl-v">v${v}</span><div><strong>${esc(t)}</strong>${items.map((i) => `<p>${esc(i)}</p>`).join('')}</div></div>`).join('')}</div></section>`;
}

/** Mostra as novidades uma vez depois da atualização. */
export function maybeShowWhatsNew(appVersion) {
  let seen = null;
  try {
    seen = localStorage.getItem(KEY);
    localStorage.setItem(KEY, appVersion);
  } catch {
    return;
  }
  if (!seen) seen = '6.9.9'; // quem já usava antes desta tela vê as novidades recentes
  if (cmp(seen, appVersion) >= 0) return;
  const items = CHANGELOG.filter(([v]) => cmp(v, seen) > 0 && cmp(v, appVersion) <= 0).slice(0, 6);
  if (!items.length) return;
  $('#wnBody').innerHTML = `<div class="changelog">${items.map(([v, t, list]) => `<div class="cl-item"><span class="cl-v">v${v}</span><div><strong>${esc(t)}</strong>${list.map((i) => `<p>${esc(i)}</p>`).join('')}</div></div>`).join('')}</div>`;
  setTimeout(() => {
    if (!document.querySelector('dialog[open]')) $('#wnDialog').showModal();
  }, 1200);
}
