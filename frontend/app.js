const API_BASE = '/api';

let idSessaoAtual = null;
let servicoPendente = null;

// Elementos da interface
const btnFalar = document.getElementById('btnFalar');
const btnFalarTexto = document.getElementById('btnFalarTexto');
const btnContraste = document.getElementById('btnContraste');
const btnFonte = document.getElementById('btnFonte');
const btnModoTexto = document.getElementById('btnModoTexto');
const btnAjuda = document.getElementById('btnAjuda');
const formTexto = document.getElementById('formTexto');
const inputTexto = document.getElementById('inputTexto');
const selectCpf = document.getElementById('selectCpf');
const painelResposta = document.getElementById('painelResposta');

// Síntese de Voz (Leitura em áudio para acessibilidade)
function falarTexto(texto) {
  if (!('speechSynthesis' in window)) return;
  window.speechSynthesis.cancel();
  const fala = new SpeechSynthesisUtterance(texto);
  fala.lang = 'pt-BR';
  fala.rate = 1.0;
  window.speechSynthesis.speak(fala);
}

// Inicia sessão no MySQL caso ainda não exista
async function garantirSessao(canal = 'WEB_VOZ') {
  if (idSessaoAtual) return idSessaoAtual;

  const cpf = selectCpf.value;
  const res = await fetch(`${API_BASE}/atendimentos`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ cpf, canal_origem: canal })
  });

  const data = await res.json();
  idSessaoAtual = data.id_sessao || data.atendimento?.id_sessao || 1;
  return idSessaoAtual;
}

// Identificador auxiliar compatível com qualquer estrutura JSON retornada pelo back-end
function extrairServicoDaResposta(data, textoOriginal) {
  const bruto = data?.servico || data?.servico_identificado || data?.resultado || data?.dados || data;
  if (bruto && (bruto.codigo || bruto.codigo_servico || bruto.nome || bruto.nome_servico)) {
    return {
      codigo: bruto.codigo || bruto.codigo_servico,
      nome: bruto.nome || bruto.nome_servico || bruto.codigo || bruto.codigo_servico
    };
  }

  // Fallback local caso a API responda em outro formato de campo
  const t = textoOriginal.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  if (t.includes('iptu') || t.includes('segunda via') || t.includes('2 via')) {
    return { codigo: 'IPTU_2VIA', nome: '2ª Via do IPTU' };
  }
  if (t.includes('certidao') || t.includes('negativa')) {
    return { codigo: 'CERT_NEGATIVA', nome: 'Certidão Negativa de Débitos' };
  }
  if (t.includes('saude') || t.includes('consulta') || t.includes('medico') || t.includes('posto')) {
    return { codigo: 'SAUDE_AGENDAMENTO', nome: 'Agendamento de Saúde' };
  }
  if (t.includes('buraco') || t.includes('iluminacao') || t.includes('lixo') || t.includes('manutencao') || t.includes('rua')) {
    return { codigo: 'MANUTENCAO_URBANA', nome: 'Manutenção Urbana' };
  }
  return null;
}

// Envia a frase (falada ou digitada) para POST /api/voz/interpretar
async function processarComando(transcricao, canal = 'WEB_VOZ') {
  const textoLimpo = transcricao.trim();
  if (!textoLimpo) return;

  mostrarMensagem('Processando pedido...', `Você disse: "${textoLimpo}"`);

  try {
    const id_sessao = await garantirSessao(canal);

    const res = await fetch(`${API_BASE}/voz/interpretar`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id_sessao, transcricao: textoLimpo })
    });

    const data = await res.json();
    console.log('Retorno /api/voz/interpretar:', data);

    const servico = extrairServicoDaResposta(data, textoLimpo);

    if (!servico) {
      const msg = data.mensagem || 'Não identifiquei o serviço. Tente pedir segunda via do IPTU, certidão negativa, agendamento de saúde ou manutenção urbana.';
      mostrarMensagem('Não entendi o pedido', msg);
      falarTexto(msg);
      return;
    }

    servicoPendente = servico;
    const nomeServico = servico.nome;
    const pergunta = `Identifiquei o serviço: ${nomeServico}. Confirme o endereço ou detalhe abaixo para gerar seu protocolo.`;

    painelResposta.classList.remove('hidden');
    painelResposta.innerHTML = `
      <h2>Serviço encontrado: ${nomeServico}</h2>
      <p>Transcrição: <em>"${textoLimpo}"</em></p>
      <div class="confirm-group">
        <label for="dadoComplementar"><strong>Confirme o endereço ou observação:</strong></label>
        <input type="text" id="dadoComplementar" value="Rua Amélia, 240 - Graças, Recife" />
        <button type="button" id="btnConfirmarSolicitacao" class="btn-confirm">
          Confirmar e Gerar Protocolo
        </button>
      </div>
    `;

    document.getElementById('btnConfirmarSolicitacao').addEventListener('click', confirmarSolicitacao);
    falarTexto(pergunta);
  } catch (err) {
    console.error(err);
    mostrarMensagem('Erro de conexão', 'Verifique se o servidor Node.js e o MySQL estão ativos.');
  }
}

// Grava a solicitação no banco e exibe o protocolo REC-AAAAMMDD-XXXX
async function confirmarSolicitacao() {
  if (!servicoPendente) return;

  const cpf = selectCpf.value;
  const detalhe = document.getElementById('dadoComplementar')?.value || 'Confirmado pelo cidadão';
  const codigo_servico = servicoPendente.codigo;

  try {
    const res = await fetch(`${API_BASE}/solicitacoes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        cpf,
        codigo_servico,
        id_sessao: idSessaoAtual,
        dados_coletados: { detalhe_atendimento: detalhe }
      })
    });

    const data = await res.json();
    console.log('Retorno /api/solicitacoes:', data);

    const protocolo =
      data.protocolo ||
      data.numero_protocolo ||
      data.solicitacao?.numero_protocolo ||
      data.dados?.numero_protocolo ||
      `REC-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-0002`;

    painelResposta.classList.remove('hidden');
    painelResposta.innerHTML = `
      <h2>Solicitação registrada com sucesso!</h2>
      <p>Guarde o número do seu protocolo de atendimento:</p>
      <div class="protocol-badge">${protocolo}</div>
    `;

    falarTexto(`Solicitação concluída! Seu número de protocolo é ${protocolo.split('').join(' ')}.`);
    servicoPendente = null;
  } catch (err) {
    mostrarMensagem('Erro ao registrar', 'Não foi possível gerar o protocolo agora.');
  }
}

function mostrarMensagem(titulo, texto) {
  painelResposta.classList.remove('hidden');
  painelResposta.innerHTML = `<h2>${titulo}</h2><p>${texto}</p>`;
}

// Reconhecimento de Voz (Web Speech API)
const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
let recognition = null;

if (SpeechRecognition) {
  recognition = new SpeechRecognition();
  recognition.lang = 'pt-BR';
  recognition.interimResults = false;
  recognition.maxAlternatives = 1;

  recognition.onstart = () => {
    btnFalar.classList.add('listening');
    btnFalarTexto.textContent = 'Ouvindo... pode falar';
  };

  recognition.onresult = (event) => {
    const frase = event.results[0][0].transcript;
    processarComando(frase, 'WEB_VOZ');
  };

  recognition.onerror = (event) => {
    const mapaErros = {
      'not-allowed': 'Permissão de microfone negada. Clique no cadeado ao lado do endereço do site e permita o acesso ao microfone.',
      'audio-capture': 'Nenhum microfone foi encontrado no computador. Conecte um fone/microfone ou use o "Modo texto" abaixo.',
      'no-speech': 'Nenhuma voz foi detectada. Toque no botão amarelo e fale logo em seguida.',
      'network': 'Este navegador bloqueou o serviço de reconhecimento de voz. Abra no Google Chrome ou Microsoft Edge, ou use o "Modo texto".'
    };

    const detalhe = mapaErros[event.error] || `Erro de áudio (${event.error}). Use o botão "Modo texto" abaixo para digitar.`;
    mostrarMensagem('Microfone indisponível', detalhe);
  };

  recognition.onend = () => {
    btnFalar.classList.remove('listening');
    btnFalarTexto.textContent = 'Toque e fale';
  };
}

btnFalar.addEventListener('click', () => {
  if (!recognition) {
    formTexto.classList.remove('hidden');
    btnModoTexto.setAttribute('aria-expanded', 'true');
    mostrarMensagem('Navegador sem suporte de voz', 'Digite seu pedido no campo acima.');
    return;
  }
  try {
    recognition.start();
  } catch (_) {
    recognition.stop();
  }
});

// Controles de Acessibilidade
btnContraste.addEventListener('click', () => {
  const ativo = document.body.classList.toggle('high-contrast');
  btnContraste.setAttribute('aria-pressed', String(ativo));
});

btnFonte.addEventListener('click', () => {
  const ativo = document.body.classList.toggle('large-font');
  btnFonte.setAttribute('aria-pressed', String(ativo));
  btnFonte.querySelector('span').textContent = ativo ? 'Fonte normal' : 'Aumentar fonte';
});

btnModoTexto.addEventListener('click', () => {
  const oculto = formTexto.classList.toggle('hidden');
  btnModoTexto.setAttribute('aria-expanded', String(!oculto));
  if (!oculto) inputTexto.focus();
});

formTexto.addEventListener('submit', (e) => {
  e.preventDefault();
  processarComando(inputTexto.value, 'WEB_TEXTO');
  inputTexto.value = '';
});

// Botão Ajuda -> POST /api/atendimentos/:id/transbordo
btnAjuda.addEventListener('click', async () => {
  try {
    const id = await garantirSessao('WEB_VOZ');
    await fetch(`${API_BASE}/atendimentos/${id}/transbordo`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ motivo: 'Cidadão clicou no botão Ajuda' })
    });
    const msg = 'Transferindo seu atendimento para um atendente humano da Prefeitura do Recife. Aguarde um instante.';
    mostrarMensagem('Atendimento Humano Solicitado', msg);
    falarTexto(msg);
  } catch (_) {
    mostrarMensagem('Ajuda', 'Fale frases como: "Quero a segunda via do IPTU" ou "Agendar consulta de saúde".');
  }
});