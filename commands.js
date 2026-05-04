import 'dotenv/config';
import { getRPSChoices } from './game.js';
import { capitalize, InstallGlobalCommands } from './utils.js';

// Command containing options

const SETUP_COMMAND = {
  name: 'setupclub',
  description: 'Set a club for this discord server',
  options: [
    {
      type: 3,
      name: 'clubname',
      description: 'Search a Club by name',
      required: true,
    },
  ],
  type: 1,
  integration_types: [0],
  contexts: [0],
}

const GET_CLUB_COMMAND = {
  name: 'getclub',
  description: 'Get information about a specific club',
  type: 1,
  integration_types: [0],
  contexts: [0],
};

const PRO_COMMAND = {
  name: 'pro',
  description: 'Enter a specific pro (player name) in the club',
  options: [
    {
      type: 3,
      name: 'proname',
      description: 'Enter a Pro name in the club',
      required: true,
    },
  ],
  type: 1,
  integration_types: [0],
  contexts: [0],
}

const MYPRO_COMMAND = {
  name: 'mypro',
  description: 'Get information about your Pro',
  type: 1,
  integration_types: [0],
  contexts: [0],
};

const UNLINK_MYPRO_COMMAND = {
  name: 'unlinkmypro',
  description: 'Unlink your Pro from your Discord account',
  type: 1,
  integration_types: [0],
  contexts: [0],
};

const GET_MEMBER_LIST_COMMAND = {
  name: 'members',
  description: 'Get a list of all members in the club',
  options: [
    {
      type: 3,
      name: 'orderby',
      description: 'Order members by a specific stat',
      required: false,
      choices: [
        { name: 'Name', value: 'name' },
        { name: 'Games Played', value: 'gamesPlayed' },
        { name: 'Goals', value: 'goals' },
        { name: 'Assists', value: 'assists' },
      ],
    },
    {
      type: 3,
      name: 'sort',
      description: 'Sort members in ascending or descending order',
      required: false,
      choices: [
        { name: 'Ascending', value: 'asc' },
        { name: 'Descending', value: 'desc' },
      ],
    }

  ],
  type: 1,
  integration_types: [0],
  contexts: [0],
}

const ASSOCIATE_PRO_WITH_DISCORD_ID_COMMAND = {
  name: 'associatepro',
  description: 'Associate your Pro with your Discord account',
  options: [
    {
      type: 3,
      name: 'proname',
      description: 'Enter your Pro name',
      required: true,
    },
  ],
  type: 1,
  integration_types: [0],
  contexts: [0],
}

const ALL_COMMANDS = [SETUP_COMMAND, GET_CLUB_COMMAND, PRO_COMMAND, MYPRO_COMMAND, UNLINK_MYPRO_COMMAND, GET_MEMBER_LIST_COMMAND, ASSOCIATE_PRO_WITH_DISCORD_ID_COMMAND];

InstallGlobalCommands(process.env.APP_ID, ALL_COMMANDS);
