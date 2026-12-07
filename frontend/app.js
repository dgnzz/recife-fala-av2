const API_BASE = '/api';

let cidadaoAtual = null;
let idSessaoAtual = null;
let pedidoAtual = null;
let ultimoProtocolo = '';
let ultimoTextoFaladoProtocolo = '';
let modoEscuta = 'PEDIDO'; // 'PEDIDO' ou 'CONFIRMACAO'

// Telas
const telas = {
  login: document.getElementById('telaLogin'),
  pedido: document.getElementById('telaPedido'),
  confirmacao: document.getElementById('telaConfirmacao'),
  protocolo: document.getElementById('telaProtocolo')
};

// Elementos gerais
const painelStatus = document.getElementById('painelStatus');
const btnContraste = document.getElementById('btnContraste');
const btnFonte = document.getElementById('btnFonte');
const btnModoTexto = document.getElementById('btnModoTexto');
const btnAjuda = document.getElementById('btnAjuda');

// Elementos Login
const formLogin = document.getElementById('formLogin');
const inputCpfLogin = document.getElementById('inputCpfLogin');
const infoCidadaoLogado = document.getElementById('infoCidadaoLogado');
const btnSair = document.getElementById('btnSair');

// Elementos Pedido
const btnFalar = document.getElementById('btnFalar');
const btnFalarTexto = document.getElementById('btnFalarTexto');
const formTexto = document.getElementById('formTexto');
const inputTexto = document.getElementById('inputTexto');

// Elementos Confirmação
const confServico = document.getElementById('confServico');
const confTranscricao = document.getElementById('confTranscricao');
const confNome = document.getElementById('confNome');
const confCpf = document.getElementById('confCpf');
const confEndereco = document.getElementById('confEndereco');
const btnResponderVoz = document.getElementById('btnResponderVoz');
const btnConfirmarSim = document.getElementById('btnConfirmarSim');
const btnConfirmarNao = document.getElementById('btnConfirmarNao');

// Elementos Protocolo
const resumoFinalTexto = document.getElementById('resumoFinalTexto');
const numeroProtocoloExibido = document.getElementById('numeroProtocoloExibido');
const btnOuvirProtocolo = document.getElementById('btnOuvirProtocolo');
const btnNovoPedido = document.getElementById('btnNovoPedido');

function falarTexto(texto) {
  if (!('speechSynthesis' in window)) return;
  window.speechSynthesis.cancel();
  const fala = new SpeechSynthesisUtterance(texto);
  fala.lang = 'pt-BR';
  fala.rate = 1.0;
  window.speechSynthesis.speak(fala);
}

function mostrarStatus(texto) {
  if (!texto) {
    painelStatus.classList.add('hidden');
    painelStatus.textContent = '';
    return;
  }
  painelStatus.textContent = texto;
  painelStatus.classList.remove('hidden');
}

function formatarCpf(cpf) {
  const nums = cpf.replace(/\D/g, '');
  if (nums.length !== 11) return cpf;
  return nums.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4');
}

function navegarPara(nomeTela) {
  Object.values(telas).forEach((el) => el.classList.add('hidden'));
  telas[nomeTela].classList.remove('hidden');
  mostrarStatus('');

  // Botão "Modo texto" aparece na tela de pedido
  if (nomeTela === 'pedido') {
    btnModoTexto.classList.remove('hidden');
  } else {
    btnModoTexto.classList.add('hidden');
  }
}

// --- ETAPA 1: LOGIN POR CPF ---
document.querySelectorAll('.btn-chip').forEach((chip) => {
  chip.addEventListener('click', () => {
    inputCpfLogin.value = chip.dataset.cpf;
  });
});

formLogin.addEventListener('submit', async (e) => {
  e.preventDefault();
  const cpfLimpo = inputCpfLogin.value.replace(/\D/g, '');

  if (cpfLimpo.length !== 11) {
    const msg = 'Digite um CPF válido com 11 números.';
    mostrarStatus(msg);
    falarTexto(msg);
    return;
  }

  mostrarStatus('Consultando cadastro...');

  try {
    const res = await fetch(`${API_BASE}/cidadaos/${cpfLimpo}`);
    const data = await res.json();

    if (!res.ok) {
      const msg = data.mensagem || 'CPF não encontrado no cadastro. Use um dos CPFs de teste abaixo.';
      mostrarStatus(msg);
      falarTexto(msg);
      return;
    }

    const bruto = data.cidadao || data;
    cidadaoAtual = {
      cpf: cpfLimpo,
      nome: bruto.nome || bruto.nome_completo || 'Cidadão Cadastrado',
      endereco: bruto.endereco || bruto.logradouro || 'Rua Amélia, 240 - Graças, Recife'
    };

    idSessaoAtual = null;
    infoCidadaoLogado.textContent = `${cidadaoAtual.nome} (${formatarCpf(cidadaoAtual.cpf)})`;
    navegarPara('pedido');
    falarTexto(`Olá, ${cidadaoAtual.nome}. Como posso ajudar hoje?`);
  } catch (err) {
    mostrarStatus('Erro de conexão com o servidor. Verifique se o Node.js e o MySQL estão ativos.');
  }
});

btnSair.addEventListener('click', () => {
  cidadaoAtual = null;
  idSessaoAtual = null;
  pedidoAtual = null;
  navegarPara('login');
  falarTexto('Sessão encerrada. Informe seu CPF para entrar.');
});

// --- ETAPA 2: PEDIDO POR VOZ OU TEXTO ---
async function garantirSessao(canal = 'WEB_VOZ') {
  if (idSessaoAtual) return idSessaoAtual;

  const res = await fetch(`${API_BASE}/atendimentos`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ cpf: cidadaoAtual.cpf, canal_origem: canal })
  });

  const data = await res.json();
  idSessaoAtual = data.id_sessao || data.atendimento?.id_sessao || 1;
  return idSessaoAtual;
}

function extrairServico(data, textoOriginal) {
  const bruto = data?.servico || data?.servico_identificado || data?.resultado || data?.dados || data;
  if (bruto && (bruto.codigo || bruto.codigo_servico || bruto.nome || bruto.nome_servico)) {
    return {
      codigo: bruto.codigo || bruto.codigo_servico,
      nome: bruto.nome || bruto.nome_servico || bruto.codigo || bruto.codigo_servico
    };
  }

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

async function processarPedido(transcricao, canal = 'WEB_VOZ') {
  const textoLimpo = transcricao.trim();
  if (!textoLimpo) return;

  mostrarStatus(`Você disse: "${textoLimpo}". Identificando serviço...`);

  try {
    const id_sessao = await garantirSessao(canal);

    const res = await fetch(`${API_BASE}/voz/interpretar`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id_sessao, transcricao: textoLimpo })
    });

    const data = await res.json();
    const servico = extrairServico(data, textoLimpo);

    if (!servico) {
      const msg = `Você disse: ${textoLimpo}. Não encontrei esse serviço. Tente pedir segunda via do IPTU, certidão negativa, agendamento de saúde ou manutenção urbana.`;
      mostrarStatus(msg);
      falarTexto(msg);
      return;
    }

    pedidoAtual = {
      codigo_servico: servico.codigo,
      nome_servico: servico.nome,
      transcricao: textoLimpo
    };

    // Preenche tela de confirmação (Etapa 3)
    confServico.textContent = pedidoAtual.nome_servico;
    confTranscricao.textContent = `"${pedidoAtual.transcricao}"`;
    confNome.textContent = cidadaoAtual.nome;
    confCpf.textContent = formatarCpf(cidadaoAtual.cpf);
    confEndereco.value = cidadaoAtual.endereco;

    navegarPara('confirmacao');

    const falaConfirmacao = `Entendi que você deseja ${pedidoAtual.nome_servico}. Confira seus dados: cidadão ${cidadaoAtual.nome}, CPF ${cidadaoAtual.cpf}, endereço ${confEndereco.value}. Esses dados estão corretos?`;
    falarTexto(falaConfirmacao);
  } catch (err) {
    mostrarStatus('Erro de conexão com a API.');
  }
}

// --- ETAPA 3: CONFIRMAÇÃO DOS DADOS ---
async function finalizarSolicitacao() {
  if (!pedidoAtual || !cidadaoAtual) return;

  mostrarStatus('Gerando protocolo...');
  const enderecoFinal = confEndereco.value.trim() || cidadaoAtual.endereco;

  try {
    const res = await fetch(`${API_BASE}/solicitacoes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        cpf: cidadaoAtual.cpf,
        codigo_servico: pedidoAtual.codigo_servico,
        id_sessao: idSessaoAtual,
        dados_coletados: {
          pedido_falado: pedidoAtual.transcricao,
          endereco: enderecoFinal
        }
      })
    });

    const data = await res.json();
    if (!res.ok) {
      const msg = data.mensagem || 'Não foi possível gerar o protocolo.';
      mostrarStatus(msg);
      falarTexto(msg);
      return;
    }

    ultimoProtocolo =
      data.protocolo ||
      data.numero_protocolo ||
      data.solicitacao?.numero_protocolo ||
      'REC-GERADO';

    numeroProtocoloExibido.textContent = ultimoProtocolo;
    resumoFinalTexto.textContent = `Pedido de ${pedidoAtual.nome_servico} registrado para ${cidadaoAtual.nome}.`;

    navegarPara('protocolo');

    ultimoTextoFaladoProtocolo = `Dados confirmados! Seu pedido de ${pedidoAtual.nome_servico} foi registrado. O número do seu protocolo é ${ultimoProtocolo.split('').join(' ')}.`;
    falarTexto(ultimoTextoFaladoProtocolo);
  } catch (err) {
    mostrarStatus('Erro ao gravar solicitação no banco de dados.');
  }
}

function voltarParaPedido() {
  pedidoAtual = null;
  navegarPara('pedido');
  falarTexto('Tudo bem. Diga novamente qual serviço você precisa.');
}

btnConfirmarSim.addEventListener('click', finalizarSolicitacao);
btnConfirmarNao.addEventListener('click', voltarParaPedido);

// --- ETAPA 4: PROTOCOLO ---
btnOuvirProtocolo.addEventListener('click', () => {
  if (ultimoTextoFaladoProtocolo) falarTexto(ultimoTextoFaladoProtocolo);
});

btnNovoPedido.addEventListener('click', () => {
  pedidoAtual = null;
  navegarPara('pedido');
  falarTexto(`Pois não, ${cidadaoAtual.nome}. Qual outro serviço você deseja?`);
});

// --- WEB SPEECH API (VOZ) ---
const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
let recognition = null;

if (SpeechRecognition) {
  recognition = new SpeechRecognition();
  recognition.lang = 'pt-BR';
  recognition.interimResults = false;
  recognition.maxAlternatives = 1;

  recognition.onstart = () => {
    if (modoEscuta === 'PEDIDO') {
      btnFalar.classList.add('listening');
      btnFalarTexto.textContent = 'Ouvindo... pode falar';
    } else {
      btnResponderVoz.textContent = 'Ouvindo... diga Sim ou Não';
    }
  };

  recognition.onresult = (event) => {
    const frase = event.results[0][0].transcript;

    if (modoEscuta === 'PEDIDO') {
      processarPedido(frase, 'WEB_VOZ');
    } else {
      const resp = frase.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      if (resp.includes('sim') || resp.includes('correto') || resp.includes('confirm') || resp.includes('pode')) {
        finalizarSolicitacao();
      } else if (resp.includes('nao') || resp.includes('errado') || resp.includes('voltar')) {
        voltarParaPedido();
      } else {
        const aviso = `Você disse "${frase}". Diga "Sim" para confirmar ou "Não" para voltar.`;
        mostrarStatus(aviso);
        falarTexto(aviso);
      }
    }
  };

  recognition.onerror = (event) => {
    const erros = {
      'not-allowed': 'Permissão de microfone negada no navegador.',
      'audio-capture': 'Nenhum microfone encontrado.',
      'no-speech': 'Nenhuma voz detectada. Tente novamente.',
      'network': 'Navegador bloqueou o serviço de voz. Use o Chrome/Edge ou o Modo texto.'
    };
    mostrarStatus(erros[event.error] || `Erro de voz (${event.error}).`);
  };

  recognition.onend = () => {
    btnFalar.classList.remove('listening');
    btnFalarTexto.textContent = 'Toque e fale';
    btnResponderVoz.textContent = 'Responder por voz ("Sim" ou "Não")';
  };
}

btnFalar.addEventListener('click', () => {
  if (!recognition) {
    formTexto.classList.remove('hidden');
    mostrarStatus('Navegador sem suporte de voz. Digite seu pedido abaixo.');
    return;
  }
  modoEscuta = 'PEDIDO';
  try {
    recognition.start();
  } catch (_) {
    recognition.stop();
  }
});

btnResponderVoz.addEventListener('click', () => {
  if (!recognition) {
    mostrarStatus('Use os botões abaixo para confirmar ou corrigir.');
    return;
  }
  modoEscuta = 'CONFIRMACAO';
  try {
    recognition.start();
  } catch (_) {
    recognition.stop();
  }
});

// --- ACESSIBILIDADE E AJUDA ---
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
  processarPedido(inputTexto.value, 'WEB_TEXTO');
  inputTexto.value = '';
});

btnAjuda.addEventListener('click', async () => {
  const msg = 'Transferindo para um atendente humano da Prefeitura do Recife. Aguarde.';
  mostrarStatus(msg);
  falarTexto(msg);
  if (cidadaoAtual) {
    try {
      const id = await garantirSessao('WEB_VOZ');
      await fetch(`${API_BASE}/atendimentos/${id}/transbordo`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ motivo: 'Cidadão acionou Ajuda' })
      });
    } catch (_) {}
  }
});
