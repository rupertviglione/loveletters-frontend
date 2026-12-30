export const DEFAULT_CATEGORIES = [
  {
    id: "tshirts",
    label: "T-shirts",
    visible: true,
    has_collections: true,
    intro_title: "",
    intro_text: "",
  },
  {
    id: "camisas",
    label: "Camisas",
    visible: true,
    has_collections: false,
    intro_title: "",
    intro_text: "",
  },
  {
    id: "totebags",
    label: "Tote Bags",
    visible: true,
    has_collections: true,
    intro_title: "",
    intro_text: "",
  },
  {
    id: "posters",
    label: "Posters",
    visible: true,
    has_collections: false,
    intro_title: "",
    intro_text: "",
  },
  {
    id: "complementos",
    label: "Complementos",
    visible: true,
    has_collections: false,
    intro_title: "",
    intro_text: "",
  },
  {
    id: "bundles",
    label: "Conjuntos",
    visible: true,
    has_collections: false,
    intro_title: "Better Together",
    intro_text: "Porque há coisas que fazem mais sentido juntas.",
  },
  {
    id: "edicao-especial",
    label: "Edição Especial",
    visible: false,
    has_collections: false,
    intro_title: "",
    intro_text: "",
  },
];

export const DEFAULT_COLLECTIONS = [
  {
    id: "o-poema-e-tu",
    label: "O poema e tu",
    visible: true,
    image:
      "https://drive.google.com/thumbnail?id=1S0mr3B1jhCGon9DJwp14yfRKFz6NVyFN&sz=w1600",
  },
  {
    id: "era-uma-vez",
    label: "Era uma vez",
    visible: true,
    image:
      "https://drive.google.com/thumbnail?id=10FF_vCtUYFF5UT25A1sF65nUL4YAS6Yu&sz=w1600",
  },
  {
    id: "write-that-love-letter",
    label: "Write that love letter",
    visible: true,
    image:
      "https://drive.google.com/thumbnail?id=1nK0rT5zo--1uF5VbzFZuQcqGy_lW_ecY&sz=w1600",
  },
  {
    id: "dare-to",
    label: "Dare to",
    visible: true,
    image:
      "https://drive.google.com/thumbnail?id=189Aphnrmx4AnoGA-SqcjIvd9PftbLfS5&sz=w1600",
  },
];

export const DEFAULT_PAGE_CONTENT = {
  home_hero_subtitle: "Sim, adoramos cartas de amor.",
  home_hero_cta: "Entrar na loja",
  home_manifesto_p1:
    "A Love Letters nasceu pelo desejo de recuperar e renovar a magia de escrever — e receber — cartas de amor.",
  home_manifesto_p2:
    "E, sim, as nossas cartas têm uma forma diferente. São para usar junto ao peito, coladas à pele, são para beijar o ombro, para vestir paredes.",
  home_manifesto_signature: "In love with myself.",
  home_we_care_title: "We care",
  home_we_care_text:
    "Na Love Letters estamos comprometidos com a utilização de têxteis biológicos produzidos com fibras naturais, fibras provenientes de materiais renováveis ou reciclados. Produzimos quantidades reduzidas das nossas peças, com o objectivo de minimizar o desperdício e, naturalmente, na selecção dos nossos parceiros, procuramos o total alinhamento com estes princípios.",
  home_editorial_phrase: "",
  marquee_cta: "VER COLECÇÕES",
  shop_title: "LOJA",
  shop_subtitle: "Usa o que sentes.",
  contact_title: "CONTACTO",
  contact_subtitle: "Escreva-nos. As suas palavras são importantes.",
  shipping_title: "Como adquirir, personalização e envios",
  shipping_subtitle:
    "Informação essencial para encomendares, personalizares, receberes ou devolveres as tuas cartas de amor.",
  shipping_how_to_order:
    "No Instagram por mensagem privada, por email ou na nossa loja online.\nMétodos de pagamento: Cartão / MBWay (via checkout online) ou transferência bancária (sendo necessário o envio de comprovativo).\nTempo de produção estimado: 5–10 dias úteis.",
  shipping_personalisation:
    "A personalização, com texto próprio, é possível, tendo um acréscimo de 5,00€ ao valor da peça e poderá ser solicitada na loja online (através da opção Personalizar em cada colecção), via DM no Instagram, ou por email.\nÉ possível escolher cores não apresentadas dos diferentes modelos.\nOs pares poema–fotografia podem ser adquiridos separadamente, não sendo possível a troca de elementos entre pares, já que a selecção representa a identidade estética e artística do projecto.",
  shipping_delivery:
    "O envio é feito através das empresas CTT ou Inpost. Existe número de registo associado a cada encomenda e poderá acompanhar todo o processo no site respectivo.\nPortes de envio: envio gratuito em Portugal em compras acima de 50€ (abaixo: 8€). Resto da Europa: 15€.\nEm caso de extravio a responsabilidade será da empresa contratada, mas a Love Letters fará o possível para garantir a entrega efectiva. Em caso de problema com o envio, troca de item, ou dano, comprovadamente, de origem, deverá contactar de imediato a Love Letters.",
  shipping_exchanges:
    "É possível solicitar a troca dos itens adquiridos, sem custos adicionais, até 7 dias após o recebimento, sendo admissíveis trocas de tamanho, cor, por dano, comprovadamente, de origem na peça, ou por item de valor igual ou superior.",
  shipping_returns:
    "Para espoletar o processo de devolução deverá contactar a Love Letters, via email, até 14 dias após receber a peça e aguardar as nossas indicações (exceptuam-se artigos personalizados, salvo defeito de fabrico).\nO item deverá ser devolvido na embalagem original, com etiquetas, sem danos ou sinais de uso. A devolução é paga pelo Cliente, excepto em caso de eventual dano, comprovadamente, de origem na peça.",
};

export const slugifyCategoryId = (raw = "") =>
  String(raw)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

export const normalizeCategories = (rawList) => {
  if (!Array.isArray(rawList) || rawList.length === 0) {
    return DEFAULT_CATEGORIES.map((c) => ({ ...c }));
  }
  const seen = new Set();
  const result = [];
  for (const item of rawList) {
    if (!item || typeof item !== "object") continue;
    const id = slugifyCategoryId(item.id || item.label || "");
    if (!id || id === "rascunhos" || id === "all" || seen.has(id)) continue;
    seen.add(id);
    result.push({
      id,
      label: String(item.label || item.pt || id).trim() || id,
      visible: item.visible !== false,
      has_collections: Boolean(item.has_collections),
      intro_title: String(item.intro_title || "").trim(),
      intro_text: String(item.intro_text || "").trim(),
    });
  }
  return result.length > 0
    ? result
    : DEFAULT_CATEGORIES.map((c) => ({ ...c }));
};

export const normalizeCollections = (rawList) => {
  if (!Array.isArray(rawList) || rawList.length === 0) {
    return DEFAULT_COLLECTIONS.map((c) => ({ ...c }));
  }
  const seen = new Set();
  const result = [];
  for (const item of rawList) {
    if (!item || typeof item !== "object") continue;
    const id = slugifyCategoryId(item.id || item.label || "");
    if (!id || id === "all" || seen.has(id)) continue;
    seen.add(id);
    result.push({
      id,
      label: String(item.label || item.pt || id).trim() || id,
      visible: item.visible !== false,
      image: String(item.image || "").trim(),
    });
  }
  return result.length > 0
    ? result
    : DEFAULT_COLLECTIONS.map((c) => ({ ...c }));
};

export const normalizePageContent = (rawObj) => {
  const merged = { ...DEFAULT_PAGE_CONTENT };
  if (rawObj && typeof rawObj === "object") {
    for (const key of Object.keys(DEFAULT_PAGE_CONTENT)) {
      if (typeof rawObj[key] === "string") {
        merged[key] = rawObj[key];
      }
    }
  }
  return merged;
};
