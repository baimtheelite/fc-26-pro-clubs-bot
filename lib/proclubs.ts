type ClubId = string | number;
type JsonValue = unknown;

const fetchJson = async (url: string): Promise<JsonValue> => {
    const res = await fetch(url);
    return res.json() as Promise<JsonValue>;
};

const baseURLApi = 'https://proclubs.ea.com/api/fc';

export const searchClubs = async (query: string): Promise<JsonValue> => {
    const encodedQuery = encodeURIComponent(query ?? '');
    return fetchJson(
        `${baseURLApi}/allTimeLeaderboard/search?platform=common-gen5&clubName=${encodedQuery}`
    );
};

export const getClubInfo = async (clubId: ClubId): Promise<JsonValue> => {
    return fetchJson(
        `${baseURLApi}/clubs/info?platform=common-gen5&clubIds=${clubId}`
    );
};

export const getClubOverallStats = async (clubId: ClubId): Promise<JsonValue> => {
    return fetchJson(
        `${baseURLApi}/clubs/overallStats?platform=common-gen5&clubIds=${clubId}`
    );
};

export const memberStats = async (clubId: ClubId): Promise<JsonValue> => {
    return fetchJson(
        `${baseURLApi}/members/stats?platform=common-gen5&clubId=${clubId}`
    );
};

export const memberCareerStats = async (clubId: ClubId): Promise<JsonValue> => {    
    return fetchJson(
        `${baseURLApi}/members/career/stats?platform=common-gen5&clubId=${clubId}`
    );
};

export const getMatchesHistory = async (
    clubId: ClubId,
    matchType: string,
    maxResultCount: number = 5
): Promise<JsonValue> => {
    return fetchJson(
        `${baseURLApi}/matches/history?platform=common-gen5&clubId=${clubId}&type=${matchType}&maxResultCount=${maxResultCount}`
    );
};