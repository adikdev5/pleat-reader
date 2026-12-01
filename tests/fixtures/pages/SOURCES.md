# Page fixtures: sources and licenses

Real pages saved with `node scripts/save-page.mjs` (caption tracks through the Commons `timedtext` API) on 31 October 2026, then trimmed (scripts, styles, images, tables, navigation and attributes removed). Each file keeps its source URL in a comment. Text is reproduced under the license below; this file is the attribution.

| File | Page type | Source | License |
| --- | --- | --- | --- |
| `news-headless-1.html` | News, no headings, with an interview | [Wikinews: Industry leaders see energy supply as the next hurdle for AI](https://en.wikinews.org/wiki/Industry_leaders_see_energy_supply_as_the_next_hurdle_for_AI) | [CC BY 2.5](https://creativecommons.org/licenses/by/2.5/) |
| `news-headless-2.html` | News, no headings | [Wikinews: Trump team urges US Supreme Court to halt looming TikTok ban](https://en.wikinews.org/wiki/Trump_team_urges_US_Supreme_Court_to_halt_looming_TikTok_ban) | CC BY 2.5 |
| `govuk-news-bold-subheads.html` | Press release, bold subheads and quotes | [GOV.UK: Everyday fixes to make life easier for millions of Britons](https://www.gov.uk/government/news/everyday-fixes-to-make-life-easier-for-millions-of-britons) | [Open Government Licence v3.0](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/) |
| `govuk-speech-wall.html` | Speech, many paragraphs, no headings | [GOV.UK: Business Secretary sets out plan for new industrial economy](https://www.gov.uk/government/speeches/business-secretary-sets-out-plan-for-new-industrial-economy) | OGL v3.0 |
| `govuk-howto-steps.html` | How-to guidance, numbered steps | [GOV.UK: Using the GOV.UK ID Check app](https://www.gov.uk/guidance/using-the-govuk-id-check-app) | OGL v3.0 |
| `govuk-faq.html` | FAQ, question headings | [GOV.UK: I-VMS frequently asked questions](https://www.gov.uk/guidance/i-vms-frequently-asked-questions) | OGL v3.0 |
| `govuk-blog-headings.html` | Blog post with headings (share-link URL line removed) | [GDS blog: GOV.UK Pay at 10](https://gds.blog.gov.uk/2026/09/02/gov-uk-pay-at-10-how-it-started-and-how-its-going/) | OGL v3.0 |
| `plos-research-paper.html` | Research paper (IMRaD), up to References | [PLOS ONE: The anisotropy of personal space](https://doi.org/10.1371/journal.pone.0217587) (Welsch, von Castell, Hecht 2019) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| `wikipedia-spacing-effect.html` | Encyclopedia article, up to See also | [Wikipedia: Spacing effect](https://en.wikipedia.org/wiki/Spacing_effect) | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |
| `mdn-intl-segmenter.html` | Technical docs with code blocks, up to Specifications; its Japanese example sentence is changed to Chinese | [MDN: Intl.Segmenter](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Intl/Segmenter) | [CC BY-SA 2.5](https://creativecommons.org/licenses/by-sa/2.5/), by Mozilla Contributors |
| `video-talk-captions.vtt` | Video caption track, several speakers (stands in for a YouTube transcript) | [Wikimedia Commons: The GLAM-Wiki Revolution](https://commons.wikimedia.org/wiki/File:The_GLAM-Wiki_Revolution.webm), English subtitles | CC BY-SA 4.0 (Joe Sutherland and contributors) |
| `video-lecture-captions.vtt` | Video caption track, one lecturer; also turned into unpunctuated auto-captions in a test | [Wikimedia Commons: Complexity Science – 1 Introduction](https://commons.wikimedia.org/wiki/File:Complexity_Science-_1_Introduction.webm), English subtitles | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) (Complexity Academy) |

`*.expect.json` holds what a person expects after reading each page. `__maps__/*.txt` are the reviewed outlines; a parser change shows up as a diff there.

YouTube's own caption files can't be redistributed (and fetching them needs YouTube's proof-of-origin token), so freely licensed Commons videos stand in. Caption tracks are read by `parseVtt` in `tests/helpers/captions.ts`; the extension itself reads YouTube's JSON.

Not yet covered: PDFs (with and without bookmarks) wait for the PDF adapter, and an arXiv HTML preprint was left out because PLOS already covers research papers.
