import 'dotenv/config';
import express from 'express';
import {
  ButtonStyleTypes,
  InteractionResponseFlags,
  InteractionResponseType,
  InteractionType,
  MessageComponentTypes,
  verifyKeyMiddleware,
} from 'discord-interactions';
import { getRandomEmoji, DiscordRequest } from './utils.js';
import { searchClubs, getClubInfo, memberStats, memberCareerStats } from './lib/proclubs.ts';
import { collect } from 'collect.js';
import { prisma } from "./lib/prisma.ts";
import { capitalize } from './utils.js';


// Create an express app
const app = express();
// Get port, or default to 3000
const PORT = process.env.PORT || 3000;
// To keep track of our active games
const activeGames = {};
// Keep track of club search results between the command and select interaction
const activeClubSearches = {};
const activeProSearches = {};

const sendNoClubConfigured = (res, { ephemeral = false } = {}) => {
  const flags = ephemeral
    ? InteractionResponseFlags.EPHEMERAL | InteractionResponseFlags.IS_COMPONENTS_V2
    : InteractionResponseFlags.IS_COMPONENTS_V2;

  return res.send({
    type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
    data: {
      flags,
      components: [
        {
          type: MessageComponentTypes.TEXT_DISPLAY,
          content: 'No club has been set for this server. Set one using /setupclub command.',
        },
      ],
    },
  });
};

const getClubGuildOrRespond = async (guildId, res, options = {}) => {
  const clubGuild = await prisma.clubGuild.findFirst({
    where: { guildId },
  });

  if (!clubGuild) {
    await sendNoClubConfigured(res, options);
    return null;
  }

  return clubGuild;
};

/**
 * Interactions endpoint URL where Discord will send HTTP requests
 * Parse request body and verifies incoming requests using discord-interactions package
 */
app.post('/interactions', verifyKeyMiddleware(process.env.PUBLIC_KEY), async function (req, res) {
  // Interaction id, type and data
  const { id, type, data } = req.body;

  /**
   * Handle verification requests
   */
  if (type === InteractionType.PING) {
    return res.send({ type: InteractionResponseType.PONG });
  }

  /**
   * Handle slash command requests
   * See https://discord.com/developers/docs/interactions/application-commands#slash-commands
   */
  if (type === InteractionType.APPLICATION_COMMAND) {
    const { name } = data;

    if (name === 'setupclub') {
      const options = data.options || [];
      const clubName = collect(options).first()?.value;

      if (!clubName) {
        return res.send({
          type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
          data: {
            flags: InteractionResponseFlags.IS_COMPONENTS_V2,
            components: [
              {
                type: MessageComponentTypes.TEXT_DISPLAY,
                content: 'No club name provided',
              },
            ],
          },
        });
      }

      let results = [];
      try {
        const data = await searchClubs(clubName);
        if (Array.isArray(data)) {
          results = data;
        } else if (Array.isArray(data?.clubs)) {
          results = data.clubs;
        } else if (Array.isArray(data?.items)) {
          results = data.items;
        }
      } catch (err) {
        console.error('Error searching clubs:', err);
      }

      if (results.length === 0) {
        return res.send({
          type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
          data: {
            flags: InteractionResponseFlags.IS_COMPONENTS_V2,
            components: [
              {
                type: MessageComponentTypes.TEXT_DISPLAY,
                content: `No clubs found for "${clubName}"`,
              },
            ],
          },
        });
      }

      const searchId = req.body.id;
      activeClubSearches[searchId] = {
        query: clubName,
        results,
      };

      const selectOptions = collect(results)
        .filter((club) => club?.clubId || club?.id)
        .take(25)
        .map((club) => {
          const clubId = club.clubId ?? club.id;
          const name = club.clubInfo?.name ?? club.name ?? club.clubName ?? `Club ${clubId}`;
          const descriptionRaw = club.region
            ? `Region: ${club.region}`
            : club.bestDivision
              ? `Div: ${club.bestDivision}`
              : undefined;

          return {
            label: name.substring(0, 100),
            value: String(clubId),
            description: descriptionRaw ? descriptionRaw.substring(0, 100) : undefined,
          };
        })
        .all();

      if (selectOptions.length === 0) {
        return res.send({
          type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
          data: {
            flags: InteractionResponseFlags.IS_COMPONENTS_V2,
            components: [
              {
                type: MessageComponentTypes.TEXT_DISPLAY,
                content: `No selectable clubs found for "${clubName}"`,
              },
            ],
          },
        });
      }

      return res.send({
        type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
        data: {
          flags: InteractionResponseFlags.IS_COMPONENTS_V2,
          components: [
            {
              type: MessageComponentTypes.TEXT_DISPLAY,
              content: `Found ${selectOptions.length} clubs for "${clubName}". Select one:`,
            },
            {
              type: MessageComponentTypes.ACTION_ROW,
              components: [
                {
                  type: MessageComponentTypes.STRING_SELECT,
                  custom_id: `select_club_${searchId}`,
                  options: selectOptions,
                },
              ],
            },
          ],
        },
      });
    }

    if (name === 'getclub') {
      //get club for this guild from db
      const guildId = String(req.body.guild_id);
      const clubGuild = await getClubGuildOrRespond(guildId, res);
      if (!clubGuild) return;

      const getClubInfoApi = await getClubInfo(clubGuild.clubId);
      const clubName = getClubInfoApi[clubGuild.clubId].name;

      console.log('Club info for clubId', clubGuild.clubId, getClubInfoApi);

      return res.send({
        type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
        data: {
          flags: InteractionResponseFlags.IS_COMPONENTS_V2,
          components: [
            {
              type: MessageComponentTypes.TEXT_DISPLAY,
              content: `Club for this server: ${clubName} (ID: ${clubGuild.clubId})`,
            },
          ],
        },
      });
    }

    if (name === 'pro') {
      //check if a club has been setup for this guild
      const guildId = String(req.body.guild_id);
      const clubGuild = await getClubGuildOrRespond(guildId, res);
      if (!clubGuild) return;

      const options = data.options || [];
      const proName = collect(options).first()?.value;

      if (!proName) {
        return res.send({
          type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
          data: {
            flags: InteractionResponseFlags.IS_COMPONENTS_V2,
            components: [
              {
                type: MessageComponentTypes.TEXT_DISPLAY,
                content: 'Pro name provided',
              },
            ],
          },
        });
      }

      const getMembers = await memberStats(clubGuild.clubId);
      const members = Array.isArray(getMembers?.members)
        ? getMembers.members
        : Object.values(getMembers?.members ?? {});

      const normalizedProName = String(proName).toLowerCase();
      const getPro = collect(members)
        .first((member) => String(member?.name ?? '').toLowerCase() === normalizedProName);

      if (!getPro) {
        return res.send({
          type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
          data: {
            flags: InteractionResponseFlags.EPHEMERAL | InteractionResponseFlags.IS_COMPONENTS_V2,
            components: [
              {
                type: MessageComponentTypes.TEXT_DISPLAY,
                content: `No Pro found with name "${proName}" in this club.`,
              },
            ],
          },
        });
      }

      return res.send({
        type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
        data: {
          flags: InteractionResponseFlags.EPHEMERAL | InteractionResponseFlags.IS_COMPONENTS_V2,
          components: [
            {
              type: MessageComponentTypes.TEXT_DISPLAY,
              content: `${getPro.name} | Games Played: ${getPro.gamesPlayed} | Goals: ${getPro.goals} | Assists: ${getPro.assists}`,
            },
            {
              type: MessageComponentTypes.ACTION_ROW,
              components: [
                {
                  label: 'Associate this Pro with my Discord ID',
                  style: ButtonStyleTypes.PRIMARY,
                  type: MessageComponentTypes.BUTTON,
                  custom_id: `save_pro_${getPro.name}`,
                },
              ],
            },
          ],
        },
      });
    }

    if (name === 'mypro') {
      const guildId = String(req.body.guild_id);
      const clubGuild = await getClubGuildOrRespond(guildId, res);
      if (!clubGuild) return;

      const myPro = await prisma.pro.findFirst({
        where: {
          clubGuildId: clubGuild.id,
          discordId: String(req.body.member.user.id),
        },
      });

      const getProCareerStats = await memberCareerStats(clubGuild.clubId);
      const proCareerStats = Array.isArray(getProCareerStats?.members)
        ? getProCareerStats.members
        : Object.values(getProCareerStats?.members ?? {});
      const proStats = collect(proCareerStats).first((member) => member?.name === myPro?.proName);

      if (!myPro) {
        return res.send({
          type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
          data: {
            flags: InteractionResponseFlags.EPHEMERAL | InteractionResponseFlags.IS_COMPONENTS_V2,
            components: [
              {
                type: MessageComponentTypes.TEXT_DISPLAY,
                content: 'You have not associated a Pro with your Discord ID yet. Use the /pro command to search for a Pro and associate it with your ID.',
              },
            ],
          },
        });
      }

      return res.send({
        type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
        data: {
          flags: InteractionResponseFlags.EPHEMERAL | InteractionResponseFlags.IS_COMPONENTS_V2,
          components: [
            {
              type: MessageComponentTypes.TEXT_DISPLAY,
              content: `
              # Your associated Pro: ${myPro.proName}

              ## Career Stats for ${myPro.proName}:

              - Games Played: ${proStats?.gamesPlayed ?? 'N/A'}
              - Goals: ${proStats?.goals ?? 'N/A'}
              - Assists: ${proStats?.assists ?? 'N/A'}
              - Man of the Match: ${proStats?.manOfTheMatch ?? 'N/A'}
              - Average Rating: ${proStats?.ratingAve ?? 'N/A'}
              - Favourite Position: ${capitalize(proStats?.favoritePosition ?? 'N/A')}
              `,
            },
          ],
        },
      });
    }

    if (name === 'unlinkmypro') {
      const guildId = String(req.body.guild_id);
      const clubGuild = await getClubGuildOrRespond(guildId, res);
      if (!clubGuild) return;

      const deleted = await prisma.pro.deleteMany({
        where: {
          clubGuildId: clubGuild.id,
          discordId: String(req.body.member.user.id),
        },
      });

      if (deleted.count === 0) {
        return res.send({
          type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
          data: {
            flags: InteractionResponseFlags.EPHEMERAL | InteractionResponseFlags.IS_COMPONENTS_V2,
            components: [
              {
                type: MessageComponentTypes.TEXT_DISPLAY,
                content: 'You have not associated a Pro with your Discord ID yet.',
              },
            ],
          },
        });
      }

      return res.send({
        type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
        data: {
          flags: InteractionResponseFlags.EPHEMERAL | InteractionResponseFlags.IS_COMPONENTS_V2,
          components: [
            {
              type: MessageComponentTypes.TEXT_DISPLAY,
              content: 'Your Pro has been unlinked from your Discord account.',
            },
          ],
        },
      });
    }

    if (name === 'members') {
      const guildId = String(req.body.guild_id);
      const clubGuild = await getClubGuildOrRespond(guildId, res);
      if (!clubGuild) return;

      const getMembers = await memberCareerStats(clubGuild.clubId);
      
      const members = Array.isArray(getMembers?.members)
        ? getMembers.members
        : Object.values(getMembers?.members ?? {});

      const associatedPros = await prisma.pro.findMany({
        where: {
          clubGuildId: clubGuild.id,
        },
      });

      const headers = ["Name", "Associated Discord ID", "Games", "Goals", "Assists"];

      const col = {
        name: Math.max(...members.map(m => m.name.length), headers[0].length),
        discordId: Math.max(...members.map(m => String(m.discordId).length), headers[1].length),
        games: Math.max(...members.map(m => String(m.gamesPlayed).length), headers[2].length),
        goals: Math.max(...members.map(m => String(m.goals).length), headers[3].length),
        assists: Math.max(...members.map(m => String(m.assists).length), headers[4].length),
      };

      const pad = (text, length) => String(text).padEnd(length, " ");

      let output = "```\n";
      output += `${pad(headers[0], col.name)} | ${pad(headers[1], col.discordId)} | ${pad(headers[2], col.games)} | ${pad(headers[3], col.goals)} | ${pad(headers[4], col.assists)}\n`;
      output += `${"-".repeat(col.name)}-+-${"-".repeat(col.discordId)}-+-${"-".repeat(col.games)}-+-${"-".repeat(col.goals)}-+-${"-".repeat(col.assists)}\n`;

      const optionsMap = collect(data.options || [])
        .keyBy('name')
        .map((option) => option.value)
        .all();

      const orderBy = optionsMap.orderby ?? 'name';
      const sortDirection = optionsMap.sort ?? 'asc';

      const sortedMembers = sortDirection === 'desc'
        ? collect(members).sortByDesc((member) => String(member?.[orderBy] ?? ''))
        : collect(members).sortBy((member) => String(member?.[orderBy] ?? ''));

      sortedMembers
        .each((member) => {
          const associatedProDiscord = associatedPros.find((pro) => pro.proName === member.name);
          output += `${pad(member.name, col.name)} | ${pad(associatedProDiscord ? `<@${associatedProDiscord.discordId}>` : "N/A", col.discordId)} | ${pad(member.gamesPlayed, col.games)} | ${pad(member.goals, col.goals)} | ${pad(member.assists, col.assists)}\n`;
        });

      output += "```";

      return res.send({
        type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
        data: {
          flags: InteractionResponseFlags.IS_COMPONENTS_V2,
          components: [
            {
              type: MessageComponentTypes.TEXT_DISPLAY,
              content: `Members stats for this club:\n ${output}`,
            },
          ],
        },
      });
    }

    if (name === 'associatepro') {
      const getGuildId = String(req.body.guild_id);
      const clubGuild = await getClubGuildOrRespond(getGuildId, res);
      if (!clubGuild) return;

      const options = data.options || [];
      const proName = collect(options).first()?.value;

      if (!proName) {
        return res.send({
          type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
          data: {
            flags: InteractionResponseFlags.EPHEMERAL | InteractionResponseFlags.IS_COMPONENTS_V2,
            components: [
              {
                type: MessageComponentTypes.TEXT_DISPLAY,
                content: 'No Pro name provided',
              },
            ],
          },
        });
      }

      const getMembers = await memberStats(clubGuild.clubId);
      const members = Array.isArray(getMembers?.members)
        ? getMembers.members
        : Object.values(getMembers?.members ?? {});

      const normalizedProName = String(proName).toLowerCase();
      const getPro = collect(members)
        .first((member) => String(member?.name ?? '').toLowerCase() === normalizedProName);

      if (!getPro) {
        return res.send({
          type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
          data: {
            flags: InteractionResponseFlags.EPHEMERAL | InteractionResponseFlags.IS_COMPONENTS_V2,
            components: [
              {
                type: MessageComponentTypes.TEXT_DISPLAY,
                content: `No Pro found with name "${proName}" in this club.`,
              },
            ],
          },
        });
      }

      const associateSearchId = req.body.id;
      activeProSearches[associateSearchId] = {
        proName: getPro.name,
        clubGuildId: clubGuild.id,
      };

      return res.send({
        type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
        data: {
          flags: InteractionResponseFlags.EPHEMERAL | InteractionResponseFlags.IS_COMPONENTS_V2,
          components: [
            {
              type: MessageComponentTypes.TEXT_DISPLAY,
              content: `Select a Discord user to associate with ${getPro.name}.`,
            },
            {
              type: MessageComponentTypes.ACTION_ROW,
              components: [
                {
                  type: MessageComponentTypes.USER_SELECT,
                  custom_id: `associate_pro_${associateSearchId}`,
                  placeholder: 'Choose a user',
                  min_values: 1,
                  max_values: 1,
                },
              ],
            },
          ],
        },
      });
    }

    console.error(`unknown command: ${name}`);
    return res.status(400).json({ error: 'unknown command' });
  }

  /**
   * Handle requests from interactive components
   */
  if (type === InteractionType.MESSAGE_COMPONENT) {
    const componentId = data.custom_id;

    if (componentId.startsWith('select_club_')) {
      const searchId = componentId.replace('select_club_', '');
      const selectedClubId = data.values[0];
      const search = activeClubSearches[searchId];

      if (!search) {
        return res.send({
          type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
          data: {
            flags: InteractionResponseFlags.EPHEMERAL | InteractionResponseFlags.IS_COMPONENTS_V2,
            components: [
              {
                type: MessageComponentTypes.TEXT_DISPLAY,
                content: 'That selection has expired. Please run /setupclub again.',
              },
            ],
          },
        });
      }

      const selectedClub = search.results.find((club) => {
        const clubId = club?.clubId ?? club?.id;
        return String(clubId) === String(selectedClubId);
      });

      delete activeClubSearches[searchId];

      if (!selectedClub) {
        return res.send({
          type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
          data: {
            flags: InteractionResponseFlags.EPHEMERAL | InteractionResponseFlags.IS_COMPONENTS_V2,
            components: [
              {
                type: MessageComponentTypes.TEXT_DISPLAY,
                content: 'Selected club not found. Please run /setupclub again.',
              },
            ],
          },
        });
      }

      const clubName = selectedClub.name ?? selectedClub.clubName ?? `Club ${selectedClubId}`;
      const region = selectedClub.region ? `Region: ${selectedClub.region}` : null;
      const division = selectedClub.bestDivision ? `Div: ${selectedClub.bestDivision}` : null;
      const extra = [region, division].filter(Boolean).join(' | ');

      const guildId = String(req.body.guild_id);
      const clubId = String(selectedClubId);
      const existingClubGuild = await prisma.clubGuild.findFirst({
        where: { guildId },
      });

      const saveClubGuildToDb = existingClubGuild
        ? await prisma.clubGuild.update({
          where: { id: existingClubGuild.id },
          data: { clubId },
        })
        : await prisma.clubGuild.create({
          data: { clubId, guildId },
        });

      if (!saveClubGuildToDb) {
        console.error('Failed to save club-guild association to database');
      } else {
        console.log('Saved club-guild association to database:', saveClubGuildToDb);
      }

      return res.send({
        type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
        data: {
          flags: InteractionResponseFlags.EPHEMERAL | InteractionResponseFlags.IS_COMPONENTS_V2,
          components: [
            {
              type: MessageComponentTypes.TEXT_DISPLAY,
              content: extra
                ? `Selected club: ${clubName} (${selectedClubId}) - ${extra}`
                : `Selected club: ${clubName} (${selectedClubId})`,
            },
          ],
        },
      });
    }

    if (componentId.startsWith('save_pro_')) {
      const proId = componentId.replace('save_pro_', '');
      const guildId = String(req.body.guild_id);
      const discordId = String(req.body.member.user.id);

      //check if a club has been setup for this guild
      const clubGuild = await getClubGuildOrRespond(guildId, res);
      if (!clubGuild) return;


      const existingPro = await prisma.pro.findFirst({
        where: {
          clubGuildId: clubGuild.id,
          proName: proId,
        },
      });

      if (existingPro) {
        return res.send({
          type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
          data: {
            flags: InteractionResponseFlags.EPHEMERAL | InteractionResponseFlags.IS_COMPONENTS_V2,
            components: [
              {
                type: MessageComponentTypes.TEXT_DISPLAY,
                content: `The Pro ${proId} is already associated with Discord ID <@${existingPro.discordId}>. Please contact an admin if you think this is a mistake.`,
              },
            ],
          },
        });
      }



      const saveProToDb = await prisma.pro.create({
        data: { clubGuildId: clubGuild.id, discordId, proName: proId },
      });

      if (!saveProToDb) {
        console.error('Failed to save pro to database');
      } else {
        console.log('Saved pro to database:', saveProToDb);
      }

      return res.send({
        type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
        data: {
          flags: InteractionResponseFlags.EPHEMERAL | InteractionResponseFlags.IS_COMPONENTS_V2,
          components: [
            {
              type: MessageComponentTypes.TEXT_DISPLAY,
              content: `Associated Pro ID ${proId} with this Discord server.`,
            },
          ],
        },
      });
    }

    if (componentId.startsWith('associate_pro_')) {
      const searchId = componentId.replace('associate_pro_', '');
      const activeSearch = activeProSearches[searchId];

      if (!activeSearch) {
        return res.send({
          type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
          data: {
            flags: InteractionResponseFlags.EPHEMERAL | InteractionResponseFlags.IS_COMPONENTS_V2,
            components: [
              {
                type: MessageComponentTypes.TEXT_DISPLAY,
                content: 'That selection has expired. Please run /associatepro again.',
              },
            ],
          },
        });
      }

      delete activeProSearches[searchId];

      const selectedDiscordId = data.values?.[0];

      if (!selectedDiscordId) {
        return res.send({
          type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
          data: {
            flags: InteractionResponseFlags.EPHEMERAL | InteractionResponseFlags.IS_COMPONENTS_V2,
            components: [
              {
                type: MessageComponentTypes.TEXT_DISPLAY,
                content: 'No user selected. Please try again.',
              },
            ],
          },
        });
      }

      const existingPro = await prisma.pro.findFirst({
        where: {
          clubGuildId: activeSearch.clubGuildId,
          proName: activeSearch.proName,
        },
      });

      if (existingPro) {
        return res.send({
          type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
          data: {
            flags: InteractionResponseFlags.EPHEMERAL | InteractionResponseFlags.IS_COMPONENTS_V2,
            components: [
              {
                type: MessageComponentTypes.TEXT_DISPLAY,
                content: `The Pro ${activeSearch.proName} is already associated with Discord ID <@${existingPro.discordId}>. Please contact an admin if you think this is a mistake.`,
              },
            ],
          },
        });
      }

      const checkExistingAssociation = await prisma.pro.findFirst({
        where: {
          clubGuildId: activeSearch.clubGuildId,
          discordId: String(selectedDiscordId),
        },
      });

      if(checkExistingAssociation) {
        return res.send({
          type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
          data: {
            flags: InteractionResponseFlags.EPHEMERAL | InteractionResponseFlags.IS_COMPONENTS_V2,
            components: [
              {
                type: MessageComponentTypes.TEXT_DISPLAY,
                content: `The Discord user <@${selectedDiscordId}> is already associated with Pro ${checkExistingAssociation.proName}. Please contact an admin if you think this is a mistake.`,
              },
            ],
          },
        });
      }

      const saveProToDb = await prisma.pro.create({
        data: {
          clubGuildId: activeSearch.clubGuildId,
          discordId: String(selectedDiscordId),
          proName: activeSearch.proName,
        },
      });

      if (!saveProToDb) {
        console.error('Failed to save pro to database');
      } else {
        console.log('Saved pro to database:', saveProToDb);
      }

      return res.send({
        type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
        data: {
          flags: InteractionResponseFlags.EPHEMERAL | InteractionResponseFlags.IS_COMPONENTS_V2,
          components: [
            {
              type: MessageComponentTypes.TEXT_DISPLAY,
              content: `Associated Pro ${activeSearch.proName} with <@${selectedDiscordId}>.`,
            },
          ],
        },
      });
    }

    // if (componentId.startsWith('associate_pro_')) {
      
    // }
  }

  console.error('unknown interaction type', type);
  return res.status(400).json({ error: 'unknown interaction type' });
});

app.listen(PORT, () => {
  console.log('Listening on port', PORT);
});
