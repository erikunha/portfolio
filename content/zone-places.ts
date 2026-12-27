import { foldSearchText } from './search-fold';
import type { SiteLocale } from './site-locale';

type PlaceName = { city: string; country: string; in?: string | undefined };

export type ZonePlaceCopy = PlaceName & { aliases?: string[] | undefined };

const enPlace = (city: string, country: string): PlaceName => ({ city, country });
const ptPlace = (city: string, country: string, preposition: string): PlaceName => ({
  city,
  country,
  in: preposition,
});

const PLACES: Record<string, Record<SiteLocale, PlaceName>> = {
  'America/Los_Angeles': {
    en: enPlace('Los Angeles', 'United States'),
    pt: ptPlace('Los Angeles', 'Estados Unidos', 'nos'),
  },
  'America/New_York': {
    en: enPlace('New York', 'United States'),
    pt: ptPlace('Nova York', 'Estados Unidos', 'nos'),
  },
  'America/Chicago': {
    en: enPlace('Chicago', 'United States'),
    pt: ptPlace('Chicago', 'Estados Unidos', 'nos'),
  },
  'America/Toronto': {
    en: enPlace('Toronto', 'Canada'),
    pt: ptPlace('Toronto', 'Canadá', 'no'),
  },
  'America/Mexico_City': {
    en: enPlace('Mexico City', 'Mexico'),
    pt: ptPlace('Cidade do México', 'México', 'no'),
  },
  'America/Sao_Paulo': {
    en: enPlace('Sao Paulo', 'Brazil'),
    pt: ptPlace('São Paulo', 'Brasil', 'no'),
  },
  'America/Argentina/Buenos_Aires': {
    en: enPlace('Buenos Aires', 'Argentina'),
    pt: ptPlace('Buenos Aires', 'Argentina', 'na'),
  },
  'America/Bogota': {
    en: enPlace('Bogota', 'Colombia'),
    pt: ptPlace('Bogotá', 'Colômbia', 'na'),
  },
  'Europe/London': {
    en: enPlace('London', 'United Kingdom'),
    pt: ptPlace('Londres', 'Reino Unido', 'no'),
  },
  'Europe/Lisbon': {
    en: enPlace('Lisbon', 'Portugal'),
    pt: ptPlace('Lisboa', 'Portugal', 'em'),
  },
  'Europe/Madrid': {
    en: enPlace('Madrid', 'Spain'),
    pt: ptPlace('Madri', 'Espanha', 'na'),
  },
  'Europe/Paris': {
    en: enPlace('Paris', 'France'),
    pt: ptPlace('Paris', 'França', 'na'),
  },
  'Europe/Berlin': {
    en: enPlace('Berlin', 'Germany'),
    pt: ptPlace('Berlim', 'Alemanha', 'na'),
  },
  'Europe/Amsterdam': {
    en: enPlace('Amsterdam', 'Netherlands'),
    pt: ptPlace('Amsterdã', 'Países Baixos', 'nos'),
  },
  'Europe/Warsaw': {
    en: enPlace('Warsaw', 'Poland'),
    pt: ptPlace('Varsóvia', 'Polônia', 'na'),
  },
  'Europe/Dublin': {
    en: enPlace('Dublin', 'Ireland'),
    pt: ptPlace('Dublin', 'Irlanda', 'na'),
  },
  'Europe/Zurich': {
    en: enPlace('Zurich', 'Switzerland'),
    pt: ptPlace('Zurique', 'Suíça', 'na'),
  },
  'Asia/Jerusalem': {
    en: enPlace('Jerusalem', 'Israel'),
    pt: ptPlace('Jerusalém', 'Israel', 'em'),
  },
  'Asia/Dubai': {
    en: enPlace('Dubai', 'UAE'),
    pt: ptPlace('Dubai', 'Emirados Árabes Unidos', 'nos'),
  },
  'Asia/Kolkata': {
    en: enPlace('Kolkata', 'India'),
    pt: ptPlace('Calcutá', 'Índia', 'na'),
  },
  'Asia/Singapore': {
    en: enPlace('Singapore', 'Singapore'),
    pt: ptPlace('Singapura', 'Singapura', 'em'),
  },
  'Asia/Tokyo': {
    en: enPlace('Tokyo', 'Japan'),
    pt: ptPlace('Tóquio', 'Japão', 'no'),
  },
  'Australia/Sydney': {
    en: enPlace('Sydney', 'Australia'),
    pt: ptPlace('Sydney', 'Austrália', 'na'),
  },
  'Pacific/Auckland': {
    en: enPlace('Auckland', 'New Zealand'),
    pt: ptPlace('Auckland', 'Nova Zelândia', 'na'),
  },
  'Pacific/Honolulu': {
    en: enPlace('Honolulu', 'United States'),
    pt: ptPlace('Honolulu', 'Estados Unidos', 'nos'),
  },
  'Africa/Johannesburg': {
    en: enPlace('Johannesburg', 'South Africa'),
    pt: ptPlace('Joanesburgo', 'África do Sul', 'na'),
  },
  'Africa/Lagos': {
    en: enPlace('Lagos', 'Nigeria'),
    pt: ptPlace('Lagos', 'Nigéria', 'na'),
  },
  'Africa/Nairobi': {
    en: enPlace('Nairobi', 'Kenya'),
    pt: ptPlace('Nairóbi', 'Quênia', 'no'),
  },
  'Asia/Seoul': {
    en: enPlace('Seoul', 'South Korea'),
    pt: ptPlace('Seul', 'Coreia do Sul', 'na'),
  },
  'Asia/Shanghai': {
    en: enPlace('Shanghai', 'China'),
    pt: ptPlace('Xangai', 'China', 'na'),
  },
};

function withAliases(names: Record<SiteLocale, PlaceName>, locale: SiteLocale): ZonePlaceCopy {
  const own = names[locale];
  const shown = [own.city, own.country].map(foldSearchText);
  const aliases = Object.values<PlaceName>(names)
    .flatMap(({ city, country }) => [city, country])
    .filter((alias) => !shown.some((name) => name.includes(foldSearchText(alias))));
  return aliases.length > 0 ? { ...own, aliases: [...new Set(aliases)] } : own;
}
export function zonePlacesFor(locale: SiteLocale): Record<string, ZonePlaceCopy> {
  return Object.fromEntries(
    Object.entries(PLACES).map(([zone, names]) => [zone, withAliases(names, locale)]),
  );
}
