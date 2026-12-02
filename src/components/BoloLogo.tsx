import React from 'react';
import { motion } from 'framer-motion';

interface BoloOrbProps {
  size?: number;
  animate?: boolean;
  className?: string;
}

export const BoloOrb: React.FC<BoloOrbProps> = ({
  size = 24,
  animate = false,
  className = '',
}) => {
  return (
    <span
      aria-hidden="true"
      style={{ width: size, height: size }}
      className={`inline-block rounded-full blue-orb shrink-0 transition-transform duration-200 ${
        animate ? 'orb-wave-active' : ''
      } ${className}`}
    />
  );
};

interface AnimatedBoloOrbProps {
  isListening?: boolean;
  isGreeting?: boolean;
  isSpeaking?: boolean;
  audioLevel?: number;
}

/**
 * The signature looping animated cyan-to-purple orb logo with blinking eyes & rotating halo.
 */
export const AnimatedBoloOrb: React.FC<AnimatedBoloOrbProps> = ({
  isListening = false,
  isGreeting = false,
  isSpeaking = false,
  audioLevel = 0,
}) => {
  const active = isListening || isSpeaking;

  return (
    <div className="relative flex items-center justify-center w-20 h-20 sm:w-28 sm:h-28 md:w-32 md:h-32 shrink-0 select-none">
      {/* Extra greeting / listening wave ring */}
      {(isListening || isGreeting || isSpeaking) && (
        <motion.div
          className="absolute inset-0 rounded-full border-2 border-[#5EDFFF]/55 pointer-events-none"
          animate={{
            scale: [1, 1.28 + audioLevel * 0.2, 1],
            opacity: [0.7, 0.1, 0.7],
          }}
          transition={{ duration: isGreeting ? 1.0 : 1.5, repeat: Infinity, ease: 'easeInOut' }}
        />
      )}

      {/* Rotating outer halo ring */}
      <motion.div
        className="absolute w-[74px] h-[74px] sm:w-24 sm:h-24 md:w-28 md:h-28 border-2 border-white/25 rounded-full pointer-events-none"
        animate={{
          rotate: 360,
          scale: active ? [1, 1.08, 1] : [1, 1.04, 1],
        }}
        transition={{
          rotate: { duration: active ? 4 : 10, repeat: Infinity, ease: 'linear' },
          scale: { duration: 2.5, repeat: Infinity, ease: 'easeInOut' },
        }}
      />

      {/* Floating cyan-purple orb with blinking eyes */}
      <motion.div
        className="w-16 h-16 sm:w-20 sm:h-20 md:w-24 md:h-24 rounded-full bg-gradient-to-tr from-[#5EDFFF] to-[#8B5CF6] cosmo-glow relative flex items-center justify-center"
        animate={{
          y: [0, -6, 0],
          scale: isListening ? 1 + audioLevel * 0.12 : 1,
          boxShadow: active
            ? [
                '0 0 20px rgba(94, 223, 255, 0.6)',
                '0 0 40px rgba(139, 92, 246, 0.95)',
                '0 0 20px rgba(94, 223, 255, 0.6)',
              ]
            : [
                '0 0 16px rgba(94, 223, 255, 0.45)',
                '0 0 32px rgba(94, 223, 255, 0.8)',
                '0 0 16px rgba(94, 223, 255, 0.45)',
              ],
        }}
        transition={{ duration: active ? 1.6 : 4, repeat: Infinity, ease: 'easeInOut' }}
      >
        <div className="flex space-x-2 sm:space-x-2.5 md:space-x-3 -mt-0.5 sm:-mt-1">
          <motion.div
            className="w-1.5 h-3.5 sm:w-2 sm:h-4 md:w-2.5 md:h-5 bg-white rounded-full"
            animate={{ height: isGreeting && isListening ? [14, 5, 14] : [14, 2, 14] }}
            transition={{
              duration: isGreeting && isListening ? 0.65 : 4,
              repeat: Infinity,
              times: [0, 0.1, 0.2],
            }}
          />
          <motion.div
            className="w-1.5 h-3.5 sm:w-2 sm:h-4 md:w-2.5 md:h-5 bg-white rounded-full"
            animate={{ height: isGreeting && isListening ? [14, 5, 14] : [14, 2, 14] }}
            transition={{
              duration: isGreeting && isListening ? 0.65 : 4,
              repeat: Infinity,
              times: [0, 0.1, 0.2],
            }}
          />
        </div>
      </motion.div>
    </div>
  );
};
