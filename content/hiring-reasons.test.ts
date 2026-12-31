import { expect, it } from 'vitest';
import { HIRING_ANSWER_EXAMPLE, HIRING_REASONS } from './hiring-reasons';
import { SITE_LOCALE } from './site-locale';

it('gives English readers separate evidence for accessible screens and accurate results', () => {
  const pitch = HIRING_ANSWER_EXAMPLE[SITE_LOCALE.en];
  expect(pitch).toMatch(/frontend accessibility.*Raylu.*rebuilt.*four.*investor.*dropdown/i);
  expect(pitch).toMatch(/He also.*backend accuracy.*fixed.*team filter.*owner.*14.*74/i);
});

it('gives Portuguese readers separate evidence for accessible screens and accurate results', () => {
  const pitch = HIRING_ANSWER_EXAMPLE[SITE_LOCALE.pt];
  expect(pitch).toMatch(
    /acessibilidade.*frontend.*Raylu.*reconstruiu.*quatro.*investidores.*menus/i,
  );
  expect(pitch).toMatch(
    /Ele também.*precisão.*backend.*corrigiu.*filtro de equipe.*proprietário.*14.*74/i,
  );
});

it('grounds judgement over AI output in a release check for the portfolio assistant', () => {
  const reason = HIRING_REASONS.find((line) => line.startsWith('Judgement over AI output'));
  expect(reason).toMatch(/portfolio.*assistant.*answers.*CI.*model/);
  expect(reason).toMatch(/deterministic checks.*separate reviewer/);
});
