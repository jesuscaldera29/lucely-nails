/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts}'],
  theme: {
    extend: {
      colors: {
        cream: '#F8F2E8',
        gold: '#C5A059',
        'gold-dark': '#A8843E',
        nude: '#D8C3B5',
        rose: '#E7C9C7',
        ink: '#292321',
      },
      fontFamily: {
        serif: ['"Playfair Display"', 'Georgia', 'serif'],
        sans: ['"DM Sans"', 'system-ui', 'sans-serif'],
      },
      boxShadow: {
        luxury: '0 20px 50px -15px rgba(41, 35, 33, 0.08)',
        gold: '0 10px 30px -10px rgba(197, 160, 89, 0.35)',
      },
    },
  },
  plugins: [],
};
