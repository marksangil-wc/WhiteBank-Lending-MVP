/** Any entity class, as TypeORM's entity list expects. */
export type EntityClass = new (...args: never[]) => object;
