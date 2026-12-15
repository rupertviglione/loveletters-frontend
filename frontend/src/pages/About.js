import React from 'react';
import { useLanguage } from '@/contexts/LanguageContext';
import { motion } from 'framer-motion';

const About = () => {
  const { t } = useLanguage();

  return (
    <div className="min-h-screen pt-24 md:pt-32 pb-32" data-testid="about-page">
      <div className="py-8 md:py-12 px-4 md:px-8 lg:px-12">
        <h1 className="font-courier font-bold text-4xl md:text-6xl uppercase tracking-tight leading-none">
          {t('Sobre', 'About')}
        </h1>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2">
        <motion.div
          initial={{ opacity: 0, x: -20 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.8 }}
          className="relative aspect-square md:h-[70vh] overflow-hidden bg-muted"
        >
          <img
            src="/img/tote-o-poema-3.webp"
            alt="Love Letters"
            className="w-full h-full object-cover"
          />
        </motion.div>

        <motion.div
          initial={{ opacity: 0, x: 20 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.8, delay: 0.2 }}
          className="p-6 md:p-12 lg:p-16 flex flex-col justify-center bg-secondary/20"
        >
          <div className="space-y-6 font-serif text-base md:text-lg leading-relaxed">
            <motion.p
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.8, delay: 0.4 }}
            >
              {t(
                'A Love Letters nasceu pelo desejo de recuperar e renovar a magia de escrever — e receber — cartas de amor.',
                'Love Letters was born from the desire to recover and renew the magic of writing — and receiving — love letters.'
              )}
            </motion.p>

            <motion.p
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.8, delay: 0.6 }}
            >
              {t(
                'E, sim, as nossas cartas têm uma forma diferente. São para usar junto ao peito, coladas à pele, são para beijar o ombro, para vestir paredes.',
                'And yes, our letters have a different form. They are meant to be worn close to the heart, against the skin, to kiss the shoulder, to dress walls.'
              )}
            </motion.p>

            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.8, delay: 0.8 }}
              className="pt-4 space-y-2"
            >
              <p className="font-courier font-bold text-2xl md:text-3xl uppercase tracking-tight">
                Write that love letter.
              </p>
              <p className="font-courier font-bold text-sm md:text-base uppercase tracking-widest text-accent">
                In love with myself.
              </p>
            </motion.div>
          </div>
        </motion.div>
      </div>

      {/* We care */}
      <div className="py-16 md:py-24 px-4 md:px-8 lg:px-12 border-b border-border">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.8 }}
          className="max-w-3xl mx-auto border border-border p-6 md:p-10 bg-secondary/10 space-y-4"
        >
          <h2 className="font-courier font-bold text-xl md:text-2xl uppercase tracking-wider text-accent">
            We care
          </h2>
          <p className="font-serif text-base md:text-lg leading-relaxed text-foreground/90">
            {t(
              'Na Love Letters estamos comprometidos com a utilização de têxteis biológicos produzidos com fibras naturais, fibras provenientes de materiais renováveis ou reciclados. Produzimos quantidades reduzidas das nossas peças, com o objectivo de minimizar o desperdício e, naturalmente, na selecção dos nossos parceiros, procuramos o total alinhamento com estes princípios.',
              'At Love Letters we are committed to using organic textiles produced with natural fibres, and fibres derived from renewable or recycled materials. We produce small quantities of our pieces in order to minimise waste and, naturally, when selecting our partners, we seek complete alignment with these principles.'
            )}
          </p>
        </motion.div>
      </div>

      <div className="py-12 md:py-16 px-4 md:px-8 lg:px-12">
        <div className="max-w-4xl mx-auto space-y-4 text-center">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.8 }}
            className="font-serif text-lg md:text-xl leading-relaxed italic text-muted-foreground"
          >
            {t(
              'Cada peça é pensada com carinho, para que possas carregar contigo uma mensagem de amor, onde quer que vás.',
              'Each piece is thoughtfully designed so you can carry a message of love with you, wherever you go.'
            )}
          </motion.div>
          <p className="font-courier font-bold text-sm md:text-base uppercase tracking-wider pt-2">
            Better Together —{' '}
            <span className="font-serif italic font-normal normal-case text-muted-foreground">
              {t(
                'Porque há coisas que fazem mais sentido juntas.',
                'Because some things make more sense together.'
              )}
            </span>
          </p>
        </div>
      </div>
    </div>
  );
};

export default About;
